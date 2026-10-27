import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { outstandingFormsForAppointment } from "@/features/onboarding/server/assign";
import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplates, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #106: the calendar card shows the state of an appointment's forms,
// from the same counts as the Azi list (readinessForAppointments), and the
// dialog's list carries the date each form was completed.

let ctx: PracticeContext;
const appt: Record<"waiting" | "atCabinet" | "done" | "none", string> = {} as never;
const from = new Date(Date.now() + 1 * 86_400_000);
const to = new Date(from.getTime() + 7 * 86_400_000);

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_cfs_${randomUUID().slice(0, 12)}`, name: "Cabinet CFS", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. CFS" })
    .returning({ id: members.id });
  const [desk] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepția" })
    .returning({ id: members.id });
  ctx = { practiceId: p.id, memberId: desk.id, isAdmin: false, clinicalRole: "receptionist" };
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  const template = async (name: string) => {
    const [t] = await db1
      .insert(formTemplates)
      .values({ practiceId: p.id, kind: "previsit_intake", name, status: "active", currentVersion: 1 })
      .returning({ id: formTemplates.id });
    return t.id;
  };
  const intake = await template("Chestionar pre-consultație");
  const history = await template("Antecedente");

  const patientId = randomUUID();
  await runWithPracticeContext(ctx, (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Ioana Formulare CFS', '+40745000111', ${p.id})
    `),
  );
  let hour = 9;
  for (const key of Object.keys({ waiting: 0, atCabinet: 0, done: 0, none: 0 }) as (keyof typeof appt)[]) {
    const startsAt = new Date(from.getTime() + hour++ * 3_600_000);
    const [a] = await db1
      .insert(appointments)
      .values({
        practiceId: p.id,
        physicianId: doc.id,
        visitTypeId: vt.id,
        patientRef: patientId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
        status: "booked",
        channel: "staff",
      })
      .returning({ id: appointments.id });
    appt[key] = a.id;
  }

  const assign = (appointmentId: string, templateId: string, reason: string, extra: { inOffice?: boolean; done?: boolean } = {}) =>
    runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        insert into tier2.form_assignment
          (patient_id, practice_id, appointment_ref, form_template_ref, form_template_version, reason,
           status, in_office_only, channel, completed_at, completed_by)
        values (${patientId}, ${p.id}, ${appointmentId}, ${templateId}, 1, ${reason},
                ${extra.done ? "completed" : "pending"}, ${extra.inOffice ?? false},
                ${extra.done ? "portal" : null}, ${extra.done ? sql`'2026-10-20T08:00:00Z'::timestamptz` : null},
                ${extra.done ? "patient" : null})
      `),
    );
  await assign(appt.waiting, intake, "visit_type");
  await assign(appt.atCabinet, intake, "visit_type", { inOffice: true });
  await assign(appt.done, intake, "visit_type", { done: true });
  await assign(appt.done, history, "first_visit", { done: true });
});

describe("the forms on the calendar card (#106)", () => {
  it("gives every appointment its counts, zero when none were assigned", async () => {
    const r = await listCalendarDataForContext(ctx, { from, to });
    if (!r.ok) throw new Error(r.error.message);
    const forms = new Map(r.appointments.map((a) => [a.id, a.forms]));
    expect(forms.get(appt.waiting)).toEqual({ pending: 1, inOfficeOnly: 0, total: 1 });
    expect(forms.get(appt.atCabinet)).toEqual({ pending: 1, inOfficeOnly: 1, total: 1 });
    expect(forms.get(appt.done)).toEqual({ pending: 0, inOfficeOnly: 0, total: 2 });
    expect(forms.get(appt.none)).toEqual({ pending: 0, inOfficeOnly: 0, total: 0 });
  });

  it("leaves the forms unknown in the year view, which draws no cards", async () => {
    const r = await listCalendarDataForContext(ctx, { from, to: new Date(from.getTime() + 300 * 86_400_000) });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.appointments.every((a) => a.forms === null)).toBe(true);
  });

  it("dates the completed forms for the dialog, and only those", async () => {
    const done = await outstandingFormsForAppointment(ctx.practiceId, appt.done);
    expect(done.map((f) => f.completedAt)).toEqual(["2026-10-20T08:00:00.000Z", "2026-10-20T08:00:00.000Z"]);
    const waiting = await outstandingFormsForAppointment(ctx.practiceId, appt.waiting);
    expect(waiting.map((f) => f.completedAt)).toEqual([null]);
  });
});
