import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { handleReminderReply } from "@/features/reception/server/reconfirm";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import { markNoShows } from "@/features/schedule/server/no-show";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplates, formTemplateVersions, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// #51: a «da» to the reminder confirms the appointment it was about, and a
// confirmed appointment is never marked Neprezentat afterwards. Only an answer
// to a recent reminder counts: a «da» in another conversation confirms nothing.

let practiceId: string;
let physicianId: string;
let visitTypeId: string;
let staff: PracticeContext;
let doctor: PracticeContext;

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const HOUR = 3_600_000;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_reply_${randomUUID().slice(0, 12)}`, name: "Cabinet Memento", specialty: "cardiologie" })
    .returning({ id: practices.id });
  practiceId = p.id;
  const [d] = await db1
    .insert(members)
    .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Memento", specialty: "cardiologie" })
    .returning({ id: members.id });
  physicianId = d.id;
  const [a] = await db1
    .insert(members)
    .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "assistant", displayName: "Asistenta" })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId, name: "Control cardiologie", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  visitTypeId = vt.id;
  staff = { practiceId, memberId: a.id, isAdmin: false, clinicalRole: "assistant" };
  doctor = { practiceId, memberId: physicianId, isAdmin: false, clinicalRole: "physician" };
});

/** An appointment `daysAhead` from now, with its T-24 reminder sent `remindedHoursAgo` ago (null: none). */
async function bookReminded(daysAhead: number, remindedHoursAgo: number | null) {
  const tel = phone();
  const startsAt = new Date(Date.now() + daysAhead * 86_400_000);
  startsAt.setMinutes(0, 0, 0);
  const booked = await bookAppointmentForContext(staff, {
    visitTypeId,
    physicianId,
    startsAt,
    patient: { name: "Pacient Memento", phone: tel },
    channel: "staff",
  });
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  if (remindedHoursAgo !== null) {
    await db1
      .update(appointments)
      .set({ reminderT24SentAt: new Date(Date.now() - remindedHoursAgo * HOUR) })
      .where(eq(appointments.id, booked.appointmentId));
  }
  return { phone: tel, appointmentId: booked.appointmentId, patientId: booked.patientId!, startsAt };
}

const statusOf = async (id: string) =>
  (await db1.select({ status: appointments.status }).from(appointments).where(eq(appointments.id, id)))[0].status;

/** A follow-up from the physician, sent to this patient `hoursAgo` ago. */
async function followupSent(patientId: string, hoursAgo: number) {
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId, kind: "followup", name: "Urmărire", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "U", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  await runWithPracticeContext(doctor, async (tx) => {
    const [v] = (await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practiceId}, ${physicianId}, ${patientId}, ${ver.id}, 'confirmed', now() - interval '3 days')
      returning id
    `)) as unknown as { id: string }[];
    await tx.execute(sql`
      insert into tier2.followups
        (visit_id, patient_id, physician_id, practice_id, template_version_id, scheduled_at, sent_at, status)
      values (${v.id}, ${patientId}, ${physicianId}, ${practiceId}, ${ver.id},
              now() - interval '1 day', now() - ${`${hoursAgo} hours`}::interval, 'sent')
    `);
  });
}

describe("a reply to the reminder (#51)", () => {
  it("«da» confirms the appointment it was about, and it is never marked Neprezentat", async () => {
    const appt = await bookReminded(1, 2);
    const reply = await handleReminderReply({ practiceId, patientPhone: appt.phone, body: "Da, vin" });
    expect(reply).toMatch(/^Vă mulțumim! Programarea de .+ este confirmată\.$/);
    expect(await statusOf(appt.appointmentId)).toBe("confirmed");

    // After its time, the no-show sweep leaves a confirmed appointment alone.
    await markNoShows(new Date(appt.startsAt.getTime() + HOUR), { practiceIds: [practiceId] });
    expect(await statusOf(appt.appointmentId)).toBe("confirmed");
  });

  it("«da» without a recent reminder confirms nothing", async () => {
    const appt = await bookReminded(3, 72);
    expect(await handleReminderReply({ practiceId, patientPhone: appt.phone, body: "da" })).toBeNull();
    expect(await statusOf(appt.appointmentId)).toBe("booked");
  });

  it("«da» after a follow-up sent since the reminder answers the follow-up, not the reminder", async () => {
    const appt = await bookReminded(1, 5);
    await followupSent(appt.patientId, 1);
    expect(await handleReminderReply({ practiceId, patientPhone: appt.phone, body: "da" })).toBeNull();
    expect(await statusOf(appt.appointmentId)).toBe("booked");
  });

  it("«nu pot» confirms nothing and goes on to the reception agent", async () => {
    const appt = await bookReminded(1, 2);
    expect(await handleReminderReply({ practiceId, patientPhone: appt.phone, body: "Nu pot" })).toBeNull();
    expect(await statusOf(appt.appointmentId)).toBe("booked");
  });
});
