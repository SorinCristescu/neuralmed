import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import { registerDirectArrivalForContext } from "@/features/schedule/server/direct-arrival";
import type { PracticeContext } from "@/lib/auth/context";
import { formatAppTime } from "@/lib/datetime";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Pacient sosit (spec #1, D7; ticket #10): a patient Venit direct (no appointment)
// gets one now, on the Canal «direct». They are at the desk, so
// the appointment is confirmed, no message goes out, and the forms wait for
// the QR or the tablet.

let ctx: PracticeContext;
let physicianId = "";
let visitTypeId = "";

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const appDay = (d: Date | string) => formatAppTime(d, "yyyy-MM-dd");

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_direct_${randomUUID().slice(0, 10)}`, name: "Cabinet Sosit", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Sosit",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  const [desk] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepția" })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  // Open all day, every day: the free hours offered on a conflict exist
  // whenever CI runs.
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({
      practiceId: p.id,
      memberId: doc.id,
      weekday,
      startTime: "00:00",
      endTime: "23:59",
    });
  }
  // One consent adopted, so the forms engine has something to assign.
  const [tpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: p.id,
      kind: "consent",
      name: "Consimțământ contact",
      status: "active",
      currentVersion: 1,
      source: "starter_template",
      sourceStarterKey: "consent_gdpr_contact",
      sourceVersion: 1,
      lockedFieldKeys: ["acord"],
    })
    .returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({
    templateId: tpl.id,
    version: 1,
    schema: {
      title: "Consimțământ",
      locale: "ro",
      fields: [{ key: "acord", label: "Sunt de acord", type: "checkbox", required: true, legalCore: true }],
    },
    publishedAt: new Date(),
  });

  physicianId = doc.id;
  visitTypeId = vt.id;
  ctx = { practiceId: p.id, memberId: desk.id, isAdmin: false, clinicalRole: "receptionist" };
});

/** Another physician of the cabinet, free all day: each case books «now». */
async function freePhysician(name: string) {
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: ctx.practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: name,
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({
      practiceId: ctx.practiceId,
      memberId: doc.id,
      weekday,
      startTime: "00:00",
      endTime: "23:59",
    });
  }
  return doc.id;
}

async function appointment(id: string) {
  const [row] = (await db1.execute(sql`
    select channel, status, starts_at, patient_ref from tier1.appointments where id = ${id}
  `)) as unknown as { channel: string; status: string; starts_at: Date; patient_ref: string }[];
  return row;
}

describe("Pacient sosit", () => {
  it("a new patient gets a confirmed «direct» appointment now, forms assigned and no invitation", async () => {
    const result = await registerDirectArrivalForContext(ctx, {
      visitTypeId,
      physicianId,
      patient: { firstName: "Radu", familyName: "Sosit", name: "Radu Sosit", phone: phone() },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const appt = await appointment(result.appointmentId);
    expect(appt.channel).toBe("direct");
    expect(appt.status).toBe("confirmed");
    expect(Math.abs(new Date(appt.starts_at).getTime() - Date.now())).toBeLessThan(2 * 60_000);
    expect(result.patientId).toBe(appt.patient_ref);

    const [counts] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select
          (select count(*)::int from tier2.practice_patient
            where practice_id = ${ctx.practiceId} and patient_id = ${appt.patient_ref}) as linked,
          (select count(*)::int from tier2.form_assignment where appointment_ref = ${result.appointmentId}) as assigned,
          (select count(*)::int from tier2.patient_invitation where appointment_ref = ${result.appointmentId}) as invited
      `)) as unknown as { linked: number; assigned: number; invited: number }[],
    );
    expect(counts).toEqual({ linked: 1, assigned: 1, invited: 0 });

    // It is on the calendar (and so on Azi), under the patient's name.
    const from = new Date(Date.now() - 3600_000);
    const cal = await listCalendarDataForContext(ctx, { from, to: new Date(Date.now() + 3600_000) });
    expect(cal.ok).toBe(true);
    if (!cal.ok) return;
    const shown = cal.appointments.find((a) => a.id === result.appointmentId);
    expect(shown?.channel).toBe("direct");
    expect(shown?.patientName).toBe("Radu Sosit");
  });

  it("a patient chosen from the list gets the appointment on their record", async () => {
    const doc = await freePhysician("Dr. Revedere");
    const first = await registerDirectArrivalForContext(ctx, {
      visitTypeId,
      physicianId: doc,
      patient: { firstName: "Ana", familyName: "Revenită", name: "Ana Revenită", phone: phone() },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const firstAppt = await appointment(first.appointmentId);
    // That visit is over; she comes back later the same day.
    await db1.execute(sql`update tier1.appointments set status = 'cancelled' where id = ${first.appointmentId}`);

    const again = await registerDirectArrivalForContext(ctx, {
      visitTypeId,
      physicianId: doc,
      patient: { patientId: firstAppt.patient_ref },
    });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect((await appointment(again.appointmentId)).patient_ref).toBe(firstAppt.patient_ref);
  });

  it("when the physician is busy now, it offers today's free hours only", async () => {
    const [vt] = await db1
      .insert(visitTypes)
      .values({ practiceId: ctx.practiceId, name: "Consult scurt", specialty: "cardiologie", durationMin: 15 })
      .returning({ id: visitTypes.id });
    // A visit already running: it started ten minutes ago.
    const busyDoc = await freePhysician("Dr. Ocupat");
    const running = await registerDirectArrivalForContext(ctx, {
      visitTypeId: vt.id,
      physicianId: busyDoc,
      patient: { firstName: "Ion", familyName: "Înainte", name: "Ion Înainte", phone: phone() },
    });
    expect(running.ok).toBe(true);
    if (!running.ok) return;
    await db1
      .update(appointments)
      .set({ startsAt: new Date(Date.now() - 10 * 60_000), endsAt: new Date(Date.now() + 20 * 60_000) })
      .where(sql`id = ${running.appointmentId}`);

    const result = await registerDirectArrivalForContext(ctx, {
      visitTypeId: vt.id,
      physicianId: busyDoc,
      patient: { firstName: "Elena", familyName: "Așteaptă", name: "Elena Așteaptă", phone: phone() },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("CONFLICT");
    const today = appDay(new Date());
    // The physician works all day, so free hours are left unless the day is
    // nearly over in Romania.
    if (Number(formatAppTime(new Date(), "H")) < 23) {
      expect(result.error.alternatives?.length).toBeGreaterThan(0);
    }
    for (const slot of result.error.alternatives ?? []) {
      expect(appDay(slot.startsAt)).toBe(today);
      expect(new Date(slot.startsAt).getTime()).toBeGreaterThan(Date.now());
    }
  });

  it("refuses another cabinet's physician", async () => {
    const [other] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_direct_other_${randomUUID().slice(0, 8)}`, name: "Alt cabinet", specialty: "cardiologie" })
      .returning({ id: practices.id });
    const [stranger] = await db1
      .insert(members)
      .values({
        practiceId: other.id,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Străin",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    const result = await registerDirectArrivalForContext(ctx, {
      visitTypeId,
      physicianId: stranger.id,
      patient: { firstName: "Dan", familyName: "Greșit", name: "Dan Greșit", phone: phone() },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("GONE");
  });

  it("refuses an hour on another day", async () => {
    const result = await registerDirectArrivalForContext(ctx, {
      visitTypeId,
      physicianId,
      patient: { firstName: "Mihai", familyName: "Mâine", name: "Mihai Mâine", phone: phone() },
      startsAt: new Date(Date.now() + 26 * 3600_000),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("VALIDATION");
  });
});
