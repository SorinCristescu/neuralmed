import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { answerPortalFollowup, portalFollowupsDue } from "@/features/followup/server/portal";
import { scheduleFollowupForContext } from "@/features/followup/server/followups";
import { followupPath, sendDueFollowups } from "@/features/followup/server/send";
import type { PatientEmail } from "@/features/notifications/server/patient-email";
import type { PushSender } from "@/features/notifications/server/push";
import { listPortalFamily } from "@/features/portal/server/practices";
import { savePatientSubscription } from "@/features/portal/server/push";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import { classifyFollowupResponse } from "@/inngest/classify-followup-response";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #93: the follow-up goes out again. The Medic schedules it; when it
// falls due the patient is asked by e-mail and push, once; every account that
// sees the Pacient answers it in the portal, and no other account; the answer
// reaches the classification that existed before, and the Medic's task.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const mail = () => `fu.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email?: string): PatientPortalContext => ({ clerkUserId: `user_pfu_${randomUUID().slice(0, 12)}`, email });

const FORM = {
  title: "Cum vă simțiți după consultație?",
  locale: "ro",
  fields: [
    { key: "stare", label: "Cum vă simțiți?", type: "select", required: true, options: [{ value: "bine", label: "Bine" }, { value: "rau", label: "Mai rău" }] },
    { key: "altceva", label: "Altceva pentru medic?", type: "textarea", required: false },
  ],
};

let doctor: PracticeContext;
let templateId = "";
let noteVersionId = "";
let email = "";
let patientId = "";
let holder: PatientPortalContext;
let carer: PatientPortalContext;

beforeAll(async () => {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_pfu_${randomUUID().slice(0, 10)}`, name: "Follow Unu", specialty: "cardiologie" }).returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Follow", specialty: "cardiologie" })
    .returning({ id: members.id });
  doctor = { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: "physician" } as PracticeContext;
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: m.id, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [vt] = await db1.insert(visitTypes).values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 }).returning({ id: visitTypes.id });
  const [tmpl] = await db1.insert(formTemplates).values({ practiceId: p.id, kind: "followup", name: "Follow-up", status: "active", currentVersion: 1 }).returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({ templateId: tmpl.id, version: 1, schema: FORM, publishedAt: new Date() });
  templateId = tmpl.id;
  const [noteTmpl] = await db1.insert(formTemplates).values({ practiceId: p.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 }).returning({ id: formTemplates.id });
  const [noteVer] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: noteTmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  noteVersionId = noteVer.id;

  email = mail();
  const at = new Date(Date.now() + 5 * 86_400_000);
  at.setUTCHours(9, 0, 0, 0);
  const booked = await bookAppointmentForContext(
    doctor,
    {
      visitTypeId: vt.id,
      physicianId: doctor.memberId,
      startsAt: at,
      channel: "staff",
      patient: { name: "Ana Follow", phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email, dateOfBirth: "1975-01-01" },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  patientId = booked.patientId;
  holder = account(email);
  await listPortalFamily(holder);
  carer = account(mail());
  await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via) values (${carer.clerkUserId}, ${patientId}, 'care', 'staff')`;
});

/** A confirmed visit and a follow-up on it, already due. */
async function dueFollowup(): Promise<string> {
  const visitId = await runWithPracticeContext(doctor, async (tx) => {
    const [v] = (await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${doctor.practiceId}, ${doctor.memberId}, ${patientId}, ${noteVersionId}, 'confirmed', now())
      returning id
    `)) as unknown as { id: string }[];
    return v.id;
  });
  const scheduled = await scheduleFollowupForContext(doctor, { visitId, templateId, days: 7 });
  if (!scheduled.ok) throw new Error(scheduled.reason);
  await admin`update tier2.followups set scheduled_at = now() - interval '1 minute' where id = ${scheduled.followupId}`;
  return scheduled.followupId;
}

const status = async (id: string) => (await admin`select status, response from tier2.followups where id = ${id}`)[0] as { status: string; response: Record<string, unknown> | null };

describe("the follow-up in the portal (#93)", () => {
  it("is announced once when due, by e-mail and push, and only with the portal on", async () => {
    const id = await dueFollowup();
    expect(await sendDueFollowups({ practiceIds: [doctor.practiceId], enabled: false })).toEqual({ sent: 0, emailed: 0 });
    expect((await status(id)).status).toBe("scheduled");

    const device = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
    await savePatientSubscription(carer.clerkUserId, { endpoint: device, p256dh: "p", auth: "a" });
    const sent: PatientEmail[] = [];
    const pushed: { endpoint: string; payload: { url: string } }[] = [];
    const push: PushSender = async (sub, body) => {
      pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
      return { statusCode: 201 };
    };
    const opts = { practiceIds: [doctor.practiceId], enabled: true, email: async (m: PatientEmail) => (sent.push(m), true), push };
    expect(await sendDueFollowups(opts)).toEqual({ sent: 1, emailed: 1 });
    expect(sent[0]).toMatchObject({ kind: "followup_invite", to: email, subject: "Follow Unu: Cum vă simțiți după consultație?" });
    expect(sent[0].text).toContain(followupPath(id));
    expect(pushed.map((p) => [p.endpoint, p.payload.url])).toEqual([[device, followupPath(id)]]);
    expect((await status(id)).status).toBe("sent");

    // Claimed once: the next run announces nothing again.
    expect(await sendDueFollowups(opts)).toEqual({ sent: 0, emailed: 0 });
  });

  it("is answered by an account that sees the Pacient, once, and the answer reaches the classification", async () => {
    const id = await dueFollowup();
    await sendDueFollowups({ practiceIds: [doctor.practiceId], enabled: true, email: async () => true });

    for (const who of [holder, carer]) {
      const due = await portalFollowupsDue(who);
      expect(due.find((f) => f.id === id)).toMatchObject({ patientId, title: FORM.title, physicianName: "Dr. Follow", practiceName: "Follow Unu" });
    }
    const stranger = account(mail());
    expect(await portalFollowupsDue(stranger)).toEqual([]);
    expect(await answerPortalFollowup(stranger, { followupId: id, values: { stare: "bine" } })).toEqual({ ok: false, error: "not_found" });
    expect(await answerPortalFollowup(carer, { followupId: id, values: { stare: "poate" } })).toEqual({ ok: false, error: "invalid" });

    const emitted: unknown[] = [];
    const emit = async (e: unknown) => void emitted.push(e);
    expect(await answerPortalFollowup(carer, { followupId: id, values: { stare: "rau", altceva: "Am amețeli" } }, { emit })).toEqual({ ok: true });
    expect(emitted).toEqual([{ name: "followup.responded", data: { followupId: id, practiceId: doctor.practiceId } }]);
    const row = await status(id);
    expect(row.status).toBe("responded");
    expect(row.response).toEqual({ answers: { stare: "rau", altceva: "Am amețeli" }, via: "portal" });

    // Answered: gone from the portal, and a second answer is refused.
    expect((await portalFollowupsDue(holder)).some((f) => f.id === id)).toBe(false);
    expect(await answerPortalFollowup(holder, { followupId: id, values: { stare: "bine" } }, { emit })).toEqual({ ok: false, error: "not_found" });

    // The classification that existed before takes it from here.
    const fake: typeof runClaude = async () =>
      ({ content: [{ type: "tool_use", id: "t", name: "classify_followup", input: { classification: "needs_attention" } }] }) as unknown as Awaited<
        ReturnType<typeof runClaude>
      >;
    expect(await classifyFollowupResponse({ followupId: id, practiceId: doctor.practiceId }, { runClaudeFn: fake })).toMatchObject({
      ok: true,
      classification: "needs_attention",
      taskCreated: true,
    });
    const tasks = (await runWithPracticeContext(doctor, (tx) =>
      tx.execute(sql`select source from tier2.tasks where patient_id = ${patientId}`),
    )) as unknown as { source: string }[];
    expect(tasks.map((t) => t.source)).toContain("followup_attention");
  });
});
