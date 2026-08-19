import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  assignForAppointment,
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

// W9 acceptance (spec Phase I gate, :1157) and audit finding X-4.
//
// ⚠️ THE FIRST TEST IS X-4. Intake tokens were issued on the WhatsApp/voice
// path alone (reception/server/messages.ts:328), so a STAFF-booked appointment
// silently never received one — nothing errored, the patient just never got a
// form. That is the hardest class of defect to notice, and the only durable
// fix is placement: the engine runs inside bookAppointmentForContext, the
// single write funnel every booking channel already goes through.
//
// This test books through the staff path — the one that used to be silent —
// and asserts the assignments exist.

const CONSENT_SCHEMA = {
  title: "Consimțământ",
  locale: "ro",
  fields: [
    {
      key: "acord",
      label: "Sunt de acord",
      type: "checkbox",
      required: true,
      legalCore: true,
    },
  ],
};

let practiceId = "";
let physicianId = "";
let visitTypeId = "";
let ctx: PracticeContext;

/** Adopt a starter into this practice, as createFromStarter would. */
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
      lockedFieldKeys: ["acord"],
    })
    .returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({
    templateId: tpl.id,
    version: 1,
    schema: CONSENT_SCHEMA,
    publishedAt: new Date(),
  });
  return tpl.id;
}

async function assignmentsFor(appointmentId: string) {
  return runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select reason, status, in_office_only, required, form_template_version
      from tier2.form_assignment
      where appointment_ref = ${appointmentId}
      order by reason
    `)) as unknown as {
      reason: string;
      status: string;
      in_office_only: boolean;
      required: boolean;
      form_template_version: number;
    }[],
  );
}

describe("W9 — form assignment", () => {
  beforeAll(async () => {
    const [p] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_assign_${randomUUID().slice(0, 10)}`,
        name: "Cabinet Assign",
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
        displayName: "Dr. Assign",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    physicianId = doc.id;
    ctx = {
      practiceId,
      memberId: physicianId,
      isAdmin: true,
      clinicalRole: "physician",
    };

    // The practice adopts the three consents plus the generic intake, so the
    // engine's decisions resolve to real templates.
    await adopt("consent_gdpr_contact", "consent", "Consimțământ contact");
    await adopt("consent_gdpr_health_data", "consent", "Consimțământ date");
    await adopt("consent_audio_recording", "consent", "Consimțământ înregistrare");
    await adopt("intake_generic", "previsit_intake", "Chestionar");

    const [vt] = await db1
      .insert(visitTypes)
      .values({
        practiceId,
        name: "Consult",
        specialty: "cardiologie",
        durationMin: 30,
      })
      .returning({ id: visitTypes.id });
    visitTypeId = vt.id;
  });

  // -------------------------------------------------------------------------
  // 🔴 X-4
  // -------------------------------------------------------------------------

  it("🔴 X-4: a STAFF booking produces assignments — the path that was silent", async () => {
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 3 * 86_400_000),
      patient: { name: "Ion Popescu", phone: "+40740111222" },
      // The channel that used to receive nothing.
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    const rows = await assignmentsFor(booked.appointmentId);
    expect(rows.length).toBeGreaterThan(0);
    // A brand-new patient: the account form plus every missing consent.
    expect(rows.map((r) => r.reason)).toContain("consent_missing");
    expect(rows.every((r) => r.status === "pending")).toBe(true);
    // The version is PINNED, so publishing a new template mid-flight does not
    // change what this patient was asked for.
    expect(rows.every((r) => r.form_template_version === 1)).toBe(true);
  });

  it("🔴 recording consent is assigned IN-OFFICE ONLY (Law 46/2003)", async () => {
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 4 * 86_400_000),
      patient: { name: "Maria Ionescu", phone: "+40740111333" },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    const rows = await assignmentsFor(booked.appointmentId);
    const inOffice = rows.filter((r) => r.in_office_only);
    // Exactly one: the audio-recording consent, and nothing else.
    expect(inOffice).toHaveLength(1);
  });

  it("🔴 a remote channel cannot complete an in-office-only assignment", async () => {
    // The 0069 constraint. Law 46/2003 requires the recording consent to be
    // collected at the visit; a portal completion is precisely what it forbids.
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 5 * 86_400_000),
      patient: { name: "Vlad Georgescu", phone: "+40740111444" },
      channel: "staff",
    });
    if (!booked.ok) return;

    let error = "";
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          update tier2.form_assignment
          set status = 'completed', channel = 'portal',
              completed_at = now(), completed_by = 'patient'
          where appointment_ref = ${booked.appointmentId} and in_office_only
        `),
      );
    } catch (err) {
      let cur: unknown = err;
      while (cur instanceof Error) {
        error += ` ${cur.message}`;
        cur = cur.cause;
      }
    }
    expect(error).toMatch(/in_office_channel/i);

    // The kiosk is allowed — that IS in the office.
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.form_assignment
        set status = 'completed', channel = 'kiosk',
            completed_at = now(), completed_by = 'patient'
        where appointment_ref = ${booked.appointmentId} and in_office_only
      `),
    );
  });

  it("a completed assignment must say WHO completed it", async () => {
    // §6.5: staff-assisted completion "must be recorded, not hidden".
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 6 * 86_400_000),
      patient: { name: "Ana Radu", phone: "+40740111555" },
      channel: "staff",
    });
    if (!booked.ok) return;

    let error = "";
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          update tier2.form_assignment set status = 'completed'
          where appointment_ref = ${booked.appointmentId}
        `),
      );
    } catch (err) {
      let cur: unknown = err;
      while (cur instanceof Error) {
        error += ` ${cur.message}`;
        cur = cur.cause;
      }
    }
    expect(error).toMatch(/completion_is_attributed/i);
  });

  // -------------------------------------------------------------------------
  // Idempotence and the returning patient
  // -------------------------------------------------------------------------

  it("re-running the engine adds nothing — a reschedule must not duplicate", async () => {
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 7 * 86_400_000),
      patient: { name: "Dan Marin", phone: "+40740111666" },
      channel: "staff",
    });
    if (!booked.ok) return;

    const before = await assignmentsFor(booked.appointmentId);
    const [appt] = await db1
      .select({ patientRef: appointments.patientRef })
      .from(appointments)
      .where(eq(appointments.id, booked.appointmentId));

    const rerun = await assignForAppointment({
      practiceId,
      appointmentId: booked.appointmentId,
      patientId: appt.patientRef,
    });
    // §6.4 says the engine runs on creation, on type change, AND on a schedule
    // before the visit — three triggers, so repeating has to be safe.
    expect(rerun.written).toBe(0);
    expect(await assignmentsFor(booked.appointmentId)).toHaveLength(before.length);
  });

  it("only ONE live invitation exists per appointment", async () => {
    // Two working links to one person's record is one more than intended.
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 8 * 86_400_000),
      patient: { name: "Elena Pop", phone: "+40740111777" },
      channel: "staff",
    });
    if (!booked.ok) return;

    const [appt] = await db1
      .select({ patientRef: appointments.patientRef })
      .from(appointments)
      .where(eq(appointments.id, booked.appointmentId));
    const rerun = await assignForAppointment({
      practiceId,
      appointmentId: booked.appointmentId,
      patientId: appt.patientRef,
      contact: { phone: "+40740111777" },
    });
    expect(rerun.invitationToken).toBeNull();

    const invites = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id, token_hash, channels from tier2.patient_invitation
        where appointment_ref = ${booked.appointmentId}
      `)) as unknown as { id: string; token_hash: string; channels: string[] }[],
    );
    expect(invites).toHaveLength(1);
    // 🔴 Stored HASHED — a database leak must not hand over live invitation
    // links, each of which grants access to a named person's own record.
    expect(invites[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(invites[0].channels).toContain("whatsapp");
  });

  it("🔴 a REVOKED consent assigns nothing and is reported to the practice", async () => {
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 9 * 86_400_000),
      patient: { name: "Radu Stan", phone: "+40740111888" },
      channel: "staff",
    });
    if (!booked.ok) return;
    const [appt] = await db1
      .select({ patientRef: appointments.patientRef })
      .from(appointments)
      .where(eq(appointments.id, booked.appointmentId));

    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        insert into tier2.consents
          (patient_id, practice_id, kind, granted_at, revoked_at, method)
        values (${appt.patientRef}, ${practiceId}, 'gdpr_contact',
                now() - interval '10 days', now() - interval '1 day', 'portal')
      `),
    );

    const second = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 10 * 86_400_000),
      patient: { name: "Radu Stan", phone: "+40740111888" },
      channel: "staff",
    });
    if (!second.ok) return;

    const result = await assignForAppointment({
      practiceId,
      appointmentId: second.appointmentId,
      patientId: appt.patientRef,
    });
    // Flagged, not re-asked. Re-asking is pressure on a withdrawal that GDPR
    // Art. 7(3) requires be as easy to make as the consent was to give.
    expect(result.revokedFlags.map((f) => f.consentKind)).toContain("gdpr_contact");
    const rows = await assignmentsFor(second.appointmentId);
    const contactConsent = rows.filter((r) => r.reason === "consent_missing");
    // The other two consents are still asked for; the revoked one is not.
    expect(contactConsent.length).toBe(2);
  });

  // -------------------------------------------------------------------------
  // The front-desk readiness view (§6.4)
  // -------------------------------------------------------------------------

  it("reports who is ready and who is not", async () => {
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 11 * 86_400_000),
      patient: { name: "Ioana Vlad", phone: "+40740111999" },
      channel: "staff",
    });
    if (!booked.ok) return;

    const [readiness] = await readinessForAppointments(practiceId, [
      booked.appointmentId,
    ]);
    expect(readiness).toBeDefined();
    expect(readiness.pending).toBeGreaterThan(0);
    // The recording consent cannot be done remotely — the front desk needs to
    // know that separately, because chasing the patient will not clear it.
    expect(readiness.inOfficeOnly).toBe(1);
  });

  it("another practice sees no assignments", async () => {
    const [other] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_assign2_${randomUUID().slice(0, 10)}`,
        name: "Alt cabinet",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });

    const rows = await runWithPracticeContext(
      { ...ctx, practiceId: other.id },
      async (tx) =>
        (await tx.execute(sql`
          select id from tier2.form_assignment where practice_id = ${practiceId}
        `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });
});
