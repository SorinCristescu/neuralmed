import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  outstandingFormsForAppointment,
  readinessForAppointments,
} from "@/features/onboarding/server/assign";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// W9 UI (plan phase A). The drill-in read path that did not exist:
// readinessForAppointments returns COUNTS, and a front desk told "3 pending"
// cannot act on it. These assert the counts and the per-form detail agree, and
// that the in-office-only distinction survives — it is the one state chasing
// the patient cannot clear.

const SCHEMA = {
  title: "Formular",
  locale: "ro",
  fields: [{ key: "camp", label: "Câmp", type: "text", required: false }],
};

let practiceId = "";
let physicianId = "";
let visitTypeId = "";
let ctx: PracticeContext;

async function adopt(starterKey: string, kind: string, name: string) {
  const [tpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId,
      kind,
      name,
      status: "active",
      currentVersion: 1,
      source: "starter_template",
      sourceStarterKey: starterKey,
      sourceVersion: 1,
    })
    .returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({
    templateId: tpl.id,
    version: 1,
    schema: SCHEMA,
    publishedAt: new Date(),
  });
  return tpl.id;
}

let slot = 0;
async function bookFor(name: string, phone: string) {
  slot += 1;
  const booked = await bookAppointmentForContext(ctx, {
    visitTypeId,
    physicianId,
    startsAt: new Date(Date.now() + 3 * 86_400_000 + slot * 3_600_000),
    patient: { name, phone },
    channel: "staff",
  });
  if (!booked.ok) throw new Error("booking failed");
  const [appt] = await db1
    .select({ patientRef: appointments.patientRef })
    .from(appointments)
    .where(sql`${appointments.id} = ${booked.appointmentId}`);
  return { appointmentId: booked.appointmentId, patientId: appt.patientRef };
}

describe("W9 UI — readiness and the drill-in", () => {
  beforeAll(async () => {
    const [p] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_ready_${randomUUID().slice(0, 10)}`,
        name: "Cabinet Readiness",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceId = p.id;

    const [doc] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Readiness",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    physicianId = doc.id;
    ctx = { practiceId, memberId: physicianId, isAdmin: true, clinicalRole: "physician" };

    await adopt("consent_gdpr_contact", "consent", "Consimțământ contact");
    await adopt("consent_gdpr_health_data", "consent", "Consimțământ date");
    await adopt("consent_audio_recording", "consent", "Consimțământ înregistrare");
    await adopt("intake_generic", "previsit_intake", "Chestionar");

    const [vt] = await db1
      .insert(visitTypes)
      .values({ practiceId, name: "Consult", specialty: "cardiologie", durationMin: 30 })
      .returning({ id: visitTypes.id });
    visitTypeId = vt.id;
  });

  it("counts and detail agree for the same appointment", async () => {
    const s = await bookFor("Ion Ready", "+40740333111");

    const [counts] = await readinessForAppointments(practiceId, [s.appointmentId]);
    const forms = await outstandingFormsForAppointment(practiceId, s.appointmentId);

    expect(counts).toBeDefined();
    expect(forms.length).toBe(counts.total);
    expect(forms.filter((f) => f.status !== "completed" && f.status !== "waived").length)
      .toBe(counts.pending);
    expect(forms.filter((f) => f.inOfficeOnly).length).toBe(counts.inOfficeOnly);
  });

  it("🔴 names the form, so the front desk knows WHAT is missing", async () => {
    // The whole reason this read path exists. "3 pending" is unactionable.
    const s = await bookFor("Maria Ready", "+40740333222");
    const forms = await outstandingFormsForAppointment(practiceId, s.appointmentId);

    expect(forms.length).toBeGreaterThan(0);
    // Real template names, resolved across the tier1/tier2 boundary.
    expect(forms.every((f) => f.formName && f.formName !== "Formular")).toBe(true);
    // And WHY each was assigned — §6.4 assigns for eight distinct reasons.
    expect(forms.every((f) => f.reason.length > 0)).toBe(true);
  });

  it("🔴 sorts the in-office-only form FIRST", async () => {
    // Burying the recording consent under three chaseable intakes is how it
    // gets missed on the day — and it is the one a phone call cannot clear.
    const s = await bookFor("Vlad Ready", "+40740333333");
    const forms = await outstandingFormsForAppointment(practiceId, s.appointmentId);

    const inOffice = forms.filter((f) => f.inOfficeOnly);
    expect(inOffice).toHaveLength(1);
    expect(forms[0].inOfficeOnly).toBe(true);
    expect(forms[0].isConsent).toBe(true);
  });

  it("an appointment with no assignments returns an empty list, not an error", async () => {
    // "We know there is nothing" and "we could not find out" must be
    // distinguishable — the badge renders them differently.
    const forms = await outstandingFormsForAppointment(practiceId, randomUUID());
    expect(forms).toEqual([]);
  });

  it("another practice sees neither counts nor detail", async () => {
    const s = await bookFor("Ana Ready", "+40740333444");
    const [other] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_ready2_${randomUUID().slice(0, 10)}`,
        name: "Alt cabinet",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });

    expect(await readinessForAppointments(other.id, [s.appointmentId])).toEqual([]);
    expect(await outstandingFormsForAppointment(other.id, s.appointmentId)).toEqual([]);
  });

  it("a completed form drops out of pending but stays in the list", async () => {
    // The front desk needs to see what was done as well as what is left —
    // a form that vanishes on completion reads as one that was never assigned.
    const s = await bookFor("Dan Ready", "+40740333555");
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.form_assignment
        set status = 'completed', completed_at = now(),
            completed_by = 'patient', channel = 'portal'
        where appointment_ref = ${s.appointmentId} and not in_office_only
          and not is_consent
      `),
    );

    const forms = await outstandingFormsForAppointment(practiceId, s.appointmentId);
    const [counts] = await readinessForAppointments(practiceId, [s.appointmentId]);
    const completed = forms.filter((f) => f.status === "completed");

    expect(completed.length).toBeGreaterThan(0);
    expect(forms.length).toBe(counts.total);
    expect(counts.pending).toBe(forms.length - completed.length);
  });
});
