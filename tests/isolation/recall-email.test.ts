import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PatientEmail } from "@/features/notifications/server/patient-email";
import { honourUnsubscribe, recallUnsubscribeUrl } from "@/features/recall/server/recall";
import { readUnsubscribeToken } from "@/features/workflows/unsubscribe";
import { runPatientRecall } from "@/inngest/recall-inactive-patients";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, patientNotificationPrefs, practices } from "@/lib/db/tier1/schema";

// Ticket #94: «E timpul pentru control» by e-mail. Only a Pacient overdue for
// the cabinet's recall window, with an active contact consent and an address,
// who did not unsubscribe and whose Cont de pacient did not turn the recall
// off; once per period of inactivity; and the e-mail's link stops it, for
// this cabinet only.

process.env.WORKFLOW_SECRET ??= "recall-test-secret-0123456789abcdefghij";

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

let practiceId = "";
let doctor: PracticeContext;
let other: PracticeContext;
let noteVersionId = "";
const ids: Record<string, string> = {};
const emailOf = (key: string) => `recall.${key}.${practiceId.slice(0, 6)}@exemplu.ro`;

async function patient(key: string, opts: { monthsAgo: number; consent?: "active" | "revoked" | "none"; email?: boolean }) {
  const id = randomUUID();
  ids[key] = id;
  await runWithPracticeContext(doctor, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, email, created_by_practice_id)
      values (${id}, ${`Pacient ${key}`}, ${`+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`},
              ${opts.email === false ? null : emailOf(key)}, ${practiceId})
    `);
    await tx.execute(sql`
      insert into tier2.visits (practice_id, patient_id, physician_id, note_template_version_id, status, started_at)
      values (${practiceId}, ${id}, ${doctor.memberId}, ${noteVersionId}, 'confirmed', now() - make_interval(months => ${opts.monthsAgo}))
    `);
    if ((opts.consent ?? "active") !== "none") {
      await tx.execute(sql`
        insert into tier2.consents (patient_id, practice_id, kind, granted_at, revoked_at, method)
        values (${id}, ${practiceId}, 'gdpr_contact', now() - interval '2 years',
                ${opts.consent === "revoked" ? sql`now() - interval '1 year'` : sql`null`}, 'in_office')
      `);
    }
  });
}

beforeAll(async () => {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_rec_${randomUUID().slice(0, 10)}`, name: "Recall Unu", specialty: "cardiologie", contactPhone: "0212345678" }).returning({ id: practices.id });
  practiceId = p.id;
  const [m] = await db1
    .insert(members)
    .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Recall" })
    .returning({ id: members.id });
  doctor = { practiceId, memberId: m.id, isAdmin: false, clinicalRole: "physician" } as PracticeContext;
  const [o] = await db1.insert(practices).values({ clerkOrgId: `org_rec_${randomUUID().slice(0, 10)}`, name: "Recall Doi", specialty: "cardiologie" }).returning({ id: practices.id });
  other = { practiceId: o.id, memberId: randomUUID(), isAdmin: true, clinicalRole: "receptionist" } as PracticeContext;
  const [tmpl] = await db1.insert(formTemplates).values({ practiceId, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 }).returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  noteVersionId = ver.id;

  await patient("due", { monthsAgo: 8 });
  await patient("noConsent", { monthsAgo: 8, consent: "none" });
  await patient("revoked", { monthsAgo: 8, consent: "revoked" });
  await patient("recent", { monthsAgo: 2 });
  await patient("noEmail", { monthsAgo: 8, email: false });
  await patient("declined", { monthsAgo: 9 });
  // «Rechemare la control» off in the portal, on the account that follows «declined».
  const account = `user_rec_${randomUUID().slice(0, 10)}`;
  await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via) values (${account}, ${ids.declined}, 'self', 'staff')`;
  await db1.insert(patientNotificationPrefs).values({ clerkUserId: account, push: true, recall: false });
});

function mailbox() {
  const sent: PatientEmail[] = [];
  return { sent, email: async (m: PatientEmail) => (sent.push(m), true) };
}

describe("the recall by e-mail (#94)", () => {
  it("writes only to the overdue Pacient with a contact consent, an address and the recall on", async () => {
    const box = mailbox();
    const result = await runPatientRecall({ practiceIds: [practiceId], emails: true, email: box.email });
    expect(result).toEqual({ created: 0, emailed: 1 });
    expect(box.sent.map((m) => m.to)).toEqual([emailOf("due")]);
    const [m] = box.sent;
    expect(m).toMatchObject({ kind: "recall", practiceId, subject: "Recall Unu: e timpul pentru control" });
    expect(m.text).toContain("Au trecut peste 6 luni de la ultima vizită dumneavoastră la Recall Unu.");
    expect(m.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.headers?.["List-Unsubscribe"]).toMatch(/\/api\/dezabonare\//);

    // No internal task any more: the e-mail replaces it.
    const tasks = (await runWithPracticeContext(doctor, (tx) =>
      tx.execute(sql`select id from tier2.tasks where practice_id = ${practiceId} and source = 'patient_recall'`),
    )) as unknown as unknown[];
    expect(tasks).toHaveLength(0);
  });

  it("writes once per period of inactivity, not every week", async () => {
    const box = mailbox();
    expect(await runPatientRecall({ practiceIds: [practiceId], emails: true, email: box.email })).toEqual({ created: 0, emailed: 0 });
    expect(box.sent).toEqual([]);
  });

  it("stops for this cabinet when the Pacient unsubscribes from the link, and the opt-out stays", async () => {
    const url = recallUnsubscribeUrl(emailOf("due"), practiceId, ids.due);
    const token = url.split("/dezabonare/")[1];
    const target = readUnsubscribeToken(token, process.env.WORKFLOW_SECRET!);
    expect(target).toEqual({ email: emailOf("due"), list: "recall", scope: `${practiceId}:${ids.due}` });
    expect(await honourUnsubscribe(target!)).toBe(true);

    // Even once the e-mail is forgotten, an unsubscribed Pacient is not written to.
    await admin`update tier2.patient_recall set emailed_at = null, opted_out_at = null where patient_id = ${ids.due}`;
    const [row] = await admin`select opted_out_at from tier2.patient_recall where patient_id = ${ids.due}`;
    expect(row.opted_out_at).not.toBeNull(); // the trigger keeps it
    const box = mailbox();
    expect((await runPatientRecall({ practiceIds: [practiceId], emails: true, email: box.email })).emailed).toBe(0);
  });

  it("keeps the recall rows inside the cabinet", async () => {
    const mine = (await runWithPracticeContext(doctor, (tx) =>
      tx.execute(sql`select patient_id from tier2.patient_recall where patient_id = ${ids.due}`),
    )) as unknown as unknown[];
    expect(mine).toHaveLength(1);
    const theirs = (await runWithPracticeContext(other, (tx) =>
      tx.execute(sql`select patient_id from tier2.patient_recall where patient_id = ${ids.due}`),
    )) as unknown as unknown[];
    expect(theirs).toHaveLength(0);
  });

  it("with the portal off, keeps today's internal task and sends nothing", async () => {
    const box = mailbox();
    const result = await runPatientRecall({ practiceIds: [practiceId], emails: false, email: box.email });
    expect(result.emailed).toBe(0);
    expect(result.created).toBeGreaterThan(0);
    expect(box.sent).toEqual([]);
  });
});
