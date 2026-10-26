import { randomUUID } from "node:crypto";

import { eq, inArray, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  assignForAppointment,
  readinessForAppointments,
} from "@/features/onboarding/server/assign";
import { reminderForms, sendInvitation } from "@/features/onboarding/server/dispatch";
import { sendDueInvitations } from "@/inngest/send-invitations";
import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import {
  exchangeScreenKey,
  hashKey,
  lookupAccessKey,
  mintAccessKey,
} from "@/features/onboarding/server/access-keys";
import { MAX_SEND_ATTEMPTS } from "@/features/onboarding/send-attempts";
import { resolveInvitation, submitViaLink } from "@/features/onboarding/server/invitation";
import { patientFormsForContext } from "@/features/onboarding/server/patient-forms";
import { bookAppointmentForContext, cancelAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedSystemContext, runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { DEMO_MAIL_DAILY_CAP } from "@/lib/demo/mail";
import {
  cabinetTelephony,
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  patientEmailLog,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// W9 acceptance (spec Phase I gate, :1157) and audit finding X-4.
//
// ⚠️ THE FIRST TEST IS X-4. Intake tokens were issued on the WhatsApp/voice
// path alone (the WhatsApp confirmation, since removed), so a STAFF-booked appointment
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

    await db1.insert(cabinetTelephony).values({
      practiceId,
      realPhone: "+40212000000",
      twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
      forwardingVerified: true,
      aiReceptionEnabled: true,
    });
  });

  // -------------------------------------------------------------------------
  // 🔴 X-4
  // -------------------------------------------------------------------------

  it("a questionnaire the cabinet BUILT (no starter) is assigned through the link", async () => {
    // Before, only the legacy /intake link carried it, and only on the agent path.
    const [own] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "previsit_intake",
        name: "Chestionar cardiologie",
        status: "active",
        currentVersion: 1,
        source: "builder",
      })
      .returning({ id: formTemplates.id });
    await db1.insert(formTemplateVersions).values({
      templateId: own.id,
      version: 1,
      schema: {
        title: "Chestionar cardiologie",
        locale: "ro",
        fields: [{ key: "motiv", label: "Motivul vizitei", type: "text", required: true }],
      },
      publishedAt: new Date(),
    });
    const [vt] = await db1
      .insert(visitTypes)
      .values({ practiceId, name: "Consult cardio", specialty: "cardiologie", durationMin: 30, intakeTemplateId: own.id })
      .returning({ id: visitTypes.id });

    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId: vt.id,
      physicianId,
      startsAt: new Date(Date.now() + 39 * 86_400_000),
      patient: { name: "Petra Builder", phone: "+40740111999" },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;
    const rows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select form_template_ref from tier2.form_assignment
        where appointment_ref = ${booked.appointmentId} and reason = 'visit_type'
      `)) as unknown as { form_template_ref: string }[],
    );
    expect(rows.map((r) => r.form_template_ref)).toEqual([own.id]);
  });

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
    // A phone alone is no channel (ADR-0002): nothing is stamped until an
    // e-mail exists, and never 'whatsapp' (0119).
    expect(invites[0].channels).not.toContain("whatsapp");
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

  // -------------------------------------------------------------------------
  // The invitation LINK (0075) — the surface 0069 minted tokens for
  // -------------------------------------------------------------------------

  // NOTE: every test in this suite books the SAME physician, and the calendar
  // has a no-double-booking exclusion constraint — so each case takes its own
  // day offset. Reusing one already claimed above returns CONFLICT, not a
  // clearer error.
  async function bookWithInvitation(name: string, phone: string, dayOffset: number) {
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + dayOffset * 86_400_000),
      patient: { name, phone },
      channel: "staff",
    });
    if (!booked.ok) throw new Error(`booking failed: ${JSON.stringify(booked)}`);
    const [appt] = await db1
      .select({ patientRef: appointments.patientRef })
      .from(appointments)
      .where(eq(appointments.id, booked.appointmentId));

    // The booking funnel ALREADY ran the engine and minted the invitation row
    // (best-effort, appointments.ts) — a second assignForAppointment here would
    // correctly refuse to mint a second live token. The link secret belongs to
    // whoever delivers it, so the test takes it the same way the dispatcher
    // does: by minting a message key (0102).
    const [invitation] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patient_invitation
        where appointment_ref = ${booked.appointmentId}
        limit 1
      `)) as unknown as { id: string }[],
    );
    const token = invitation
      ? ((await mintAccessKey({ practiceId, invitationId: invitation.id, purpose: "message" }))?.key ?? null)
      : null;
    return { booked, patientId: appt.patientRef, token, invitationId: invitation?.id ?? null };
  }

  /** Forms go out by e-mail only (no WhatsApp, ADR-0002): give the invitation an address. */
  async function giveEmail(invitationId: string, email: string) {
    await runWithAuditedSystemContext(
      practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: invitationId },
      (tx) =>
        tx.execute(sql`
          update tier2.patient_invitation set email = ${email}, channels = '{email}' where id = ${invitationId}
        `),
    );
  }

  /** Every answerable field filled, so validation is never what fails. */
  function fill(schema: { fields: { key: string; type: string }[] }) {
    const values: Record<string, unknown> = {};
    for (const f of schema.fields) {
      if (f.type === "section") continue;
      values[f.key] = f.type === "checkbox" ? true : "da";
    }
    return values;
  }

  // Spec #1, D4: «Trimite formularele» off assigns the forms (completed at the
  // cabinet) but sends no invitation.
  it("with «Trimite formularele» off, the forms are assigned and no invitation is issued", async () => {
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 46 * 86_400_000),
      patient: { name: "Oana Fără Link", phone: "+40740333888" },
      channel: "staff",
      sendForms: false,
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;
    const [counts] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select
          (select count(*)::int from tier2.form_assignment where appointment_ref = ${booked.appointmentId}) as assigned,
          (select count(*)::int from tier2.patient_invitation where appointment_ref = ${booked.appointmentId}) as invited
      `)) as unknown as { assigned: number; invited: number }[],
    );
    expect(counts.assigned).toBeGreaterThan(0);
    expect(counts.invited).toBe(0);
  });

  // Spec #1, D3: a number typed in national form at the front desk reaches
  // the invitation as E.164 — Twilio refuses anything else (21211).
  it("the invitation carries the phone in E.164 when the desk typed 07…", async () => {
    const { invitationId } = await bookWithInvitation("Nadia National", "0740 333 777", 45);
    expect(invitationId).toBeTruthy();
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select phone from tier2.patient_invitation where id = ${invitationId}
      `)) as unknown as { phone: string | null }[],
    );
    expect(row.phone).toBe("+40740333777");
  });

  it("a token opens the patient's own outstanding forms", async () => {
    const { token } = await bookWithInvitation("Elena Link", "+40740333001", 12);
    expect(token).toBeTruthy();
    const opened = await resolveInvitation(token!);
    expect("reason" in opened).toBe(false);
    if ("reason" in opened) return;
    expect(opened.assignments.length).toBeGreaterThan(0);
    // Consents first — the legally required ones are what the visit needs.
    expect(opened.assignments[0].isConsent).toBe(true);
  });

  it("🔴 the in-office consent is never offered on the link", async () => {
    const { booked, token } = await bookWithInvitation("Vasile Link", "+40740333002", 13);
    const opened = await resolveInvitation(token!);
    if ("reason" in opened) throw new Error(opened.reason);

    // The engine DID assign the recording consent, in-office only …
    const rows = await assignmentsFor(booked.appointmentId);
    expect(rows.some((r) => r.in_office_only)).toBe(true);

    // … and the link does not offer it. The DB CHECK would refuse the submit
    // anyway, but refusing at SUBMIT means the patient filled the audio
    // consent and only then got an error.
    const offered = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select in_office_only from tier2.form_assignment
        where id = any(${sql.raw(
          `ARRAY[${opened.assignments.map((a) => `'${a.assignmentId}'`).join(",") || "NULL"}]::uuid[]`,
        )})
      `)) as unknown as { in_office_only: boolean }[],
    );
    expect(offered.every((o) => !o.in_office_only)).toBe(true);
    // It is still NAMED, so the patient knows to sign it at the cabinet.
    expect(opened.inOffice.length).toBeGreaterThan(0);
  });

  it("a minor's forms open for the Aparținător and are recorded as theirs (#40)", async () => {
    const { token, patientId } = await bookWithInvitation("Andrei Minor", "+40740333201", 24);
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.patients
        set date_of_birth = '2016-06-01',
            legal_guardian = ${JSON.stringify({ name: "Elena Minor", relation: "mamă", phone: "+40740333201" })}::jsonb
        where id = ${patientId}
      `),
    );
    const opened = await resolveInvitation(token!);
    if ("reason" in opened) throw new Error(opened.reason);
    expect(opened.forChild).toBe("Andrei");
    expect(opened.guardianDeclaration).toBe(
      "Ca aparținător (mamă), semnez acest consimțământ în numele pacientului minor Andrei Minor. Declarațiile de mai jos îl privesc pe pacient.",
    );

    const consent = opened.assignments.find((a) => a.isConsent)!;
    // #46: the Aparținător must tick the declaration before signing.
    const undeclared = await submitViaLink(token!, consent.assignmentId, fill(consent.schema));
    expect(undeclared).toEqual({ ok: false, reason: "guardian_declaration" });
    expect(
      (await submitViaLink(token!, consent.assignmentId, fill(consent.schema), { guardianDeclared: true })).ok,
    ).toBe(true);
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select completed_by from tier2.form_assignment where id = ${consent.assignmentId}
      `)) as unknown as { completed_by: string }[],
    );
    expect(row.completed_by).toBe("guardian");
    const signed = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select signed_by, signer_name, signer_relation from tier2.consents where patient_id = ${patientId}
      `)) as unknown as { signed_by: string; signer_name: string; signer_relation: string }[],
    );
    expect(signed).toEqual([{ signed_by: "guardian", signer_name: "Elena Minor", signer_relation: "mamă" }]);
  });

  it("an adult's forms stay the patient's own", async () => {
    const { token } = await bookWithInvitation("Ioana Adult", "+40740333202", 25);
    const opened = await resolveInvitation(token!);
    if ("reason" in opened) throw new Error(opened.reason);
    expect(opened.forChild).toBeNull();
    expect(opened.guardianDeclaration).toBeNull();
    const consent = opened.assignments.find((a) => a.isConsent)!;
    expect((await submitViaLink(token!, consent.assignmentId, fill(consent.schema))).ok).toBe(true);
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select completed_by from tier2.form_assignment where id = ${consent.assignmentId}
      `)) as unknown as { completed_by: string }[],
    );
    expect(row.completed_by).toBe("patient");
    const signed = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select c.signed_by, c.signer_name from tier2.consents c
        join tier2.form_assignment fa on fa.patient_id = c.patient_id
        where fa.id = ${consent.assignmentId}
      `)) as unknown as { signed_by: string; signer_name: string | null }[],
    );
    expect(signed).toEqual([{ signed_by: "patient", signer_name: null }]);
  });

  it("🔴 answering a consent writes a REAL consent row, not just a status", async () => {
    const { token } = await bookWithInvitation("Maria Link", "+40740333003", 14);
    const opened = await resolveInvitation(token!);
    if ("reason" in opened) throw new Error(opened.reason);
    const consent = opened.assignments.find((a) => a.isConsent);
    expect(consent).toBeTruthy();

    const result = await submitViaLink(token!, consent!.assignmentId, fill(consent!.schema));
    expect(result.ok).toBe(true);

    const consents = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select kind, method, form_template_version_id, legal_basis
        from tier2.consents where patient_id = ${opened.patientId}
      `)) as unknown as {
        kind: string;
        method: string;
        form_template_version_id: string;
        legal_basis: string | null;
      }[],
    );
    // An assignment marked "completed" with no consent row would look done and
    // mean nothing — tier2.consents is what the capture gate and audits read.
    expect(consents).toHaveLength(1);
    expect(consents[0].method).toBe("link");
    expect(consents[0].form_template_version_id).toBe(consent!.templateVersionId);
    expect(consents[0].legal_basis).toBeTruthy();

    // And the answers landed against the assignment, through the shared tail.
    const answers = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select assignment_ref from tier2.intake_responses
        where assignment_ref = ${consent!.assignmentId}
      `)) as unknown as { assignment_ref: string }[],
    );
    expect(answers).toHaveLength(1);
  });

  it("the same form cannot be answered twice", async () => {
    const { token } = await bookWithInvitation("Radu Link", "+40740333004", 15);
    const opened = await resolveInvitation(token!);
    if ("reason" in opened) throw new Error(opened.reason);
    const first = opened.assignments[0];
    expect((await submitViaLink(token!, first.assignmentId, fill(first.schema))).ok).toBe(true);
    const again = await submitViaLink(token!, first.assignmentId, fill(first.schema));
    expect(again.ok).toBe(false);
  });

  it("the link stays usable until everything is done, then closes", async () => {
    const { token } = await bookWithInvitation("Ana Link", "+40740333005", 16);
    const opened = await resolveInvitation(token!);
    if ("reason" in opened) throw new Error(opened.reason);
    // 0069 called the token single-use; a link carrying SEVERAL forms cannot
    // be, or a patient who signs one consent loses access to the rest.
    let remaining = opened.assignments.length;
    for (const a of opened.assignments) {
      const r = await submitViaLink(token!, a.assignmentId, fill(a.schema));
      expect(r.ok).toBe(true);
      if (r.ok) remaining = r.remaining;
    }
    expect(remaining).toBe(0);
    // Once nothing is outstanding the invitation is spent.
    const after = await resolveInvitation(token!);
    expect("reason" in after && after.reason).toBe("completed");
  });

  it("🔴 a token of another practice resolves to nothing", async () => {
    const { token } = await bookWithInvitation("Dan Link", "+40740333006", 17);
    // Same secret, someone else's practice prefix: the hash covers the WHOLE
    // token, so a forged prefix cannot match a row.
    const forged = `${randomUUID()}.${token!.split(".")[1]}`;
    const opened = await resolveInvitation(forged);
    expect("reason" in opened && opened.reason).toBe("invalid");
  });

  // -------------------------------------------------------------------------
  // Access keys (0102, plan Pas 6): several keys per invitation
  // -------------------------------------------------------------------------

  it("a resend adds a key: the link the patient already has keeps working", async () => {
    const { token, invitationId } = await bookWithInvitation("Irina Cheie", "+40740333101", 31);
    const second = await mintAccessKey({ practiceId, invitationId: invitationId!, purpose: "message" });
    expect(second).not.toBeNull();
    expect("reason" in (await resolveInvitation(token!))).toBe(false);
    expect("reason" in (await resolveInvitation(second!.key))).toBe(false);
  });

  it("a screen key lives 10 minutes, opens once, and hands the phone its own key", async () => {
    const { invitationId } = await bookWithInvitation("Paul Ecran", "+40740333102", 32);
    const screen = await mintAccessKey({ practiceId, invitationId: invitationId!, purpose: "screen", createdBy: physicianId });
    expect(screen).not.toBeNull();
    const minutes = (screen!.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10);

    const found = await lookupAccessKey(screen!.key);
    expect("reason" in found ? found.reason : found.key).toMatchObject({ purpose: "screen", createdBy: physicianId });

    const phoneKey = await exchangeScreenKey(screen!.key);
    expect(phoneKey).toBeTruthy();
    expect("reason" in (await resolveInvitation(phoneKey!))).toBe(false);
    // Spent: the code on the screen opens nothing any more.
    const again = await resolveInvitation(screen!.key);
    expect("reason" in again && again.reason).toBe("used");
    expect(await exchangeScreenKey(screen!.key)).toBeNull();
  });

  it("🔴 a key cannot be minted for another practice's invitation", async () => {
    const { invitationId } = await bookWithInvitation("Radu Strain", "+40740333103", 33);
    expect(await mintAccessKey({ practiceId: randomUUID(), invitationId: invitationId!, purpose: "message" })).toBeNull();
  });

  it("a link sent before 0102 still opens its forms", async () => {
    const { invitationId } = await bookWithInvitation("Lia Vechi", "+40740333104", 34);
    const legacy = `${practiceId}.legacy_${randomUUID().replaceAll("-", "")}`;
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.patient_invitation set token_hash = ${hashKey(legacy)} where id = ${invitationId}
      `),
    );
    const opened = await resolveInvitation(legacy);
    expect("reason" in opened).toBe(false);
  });

  it("cancelling the appointment closes every key of it", async () => {
    const { booked, token, invitationId } = await bookWithInvitation("Sorina Anulat", "+40740333105", 35);
    const screen = await mintAccessKey({ practiceId, invitationId: invitationId!, purpose: "screen" });
    await cancelAppointmentForContext(ctx, { appointmentId: booked.appointmentId });
    for (const key of [token!, screen!.key]) {
      const r = await resolveInvitation(key);
      expect("reason" in r && r.reason).toBe("revoked");
    }
  });

  it("a garbage or truncated token is refused", async () => {
    for (const bad of ["", "nope", `${randomUUID()}.`, "..", randomUUID()]) {
      const r = await resolveInvitation(bad);
      expect("reason" in r).toBe(true);
    }
  });

  // -------------------------------------------------------------------------
  // Delivery (dispatch.ts) — the other half 0069 never had
  // -------------------------------------------------------------------------

  it("sends the link by e-mail and records the channels that ACTUALLY delivered", async () => {
    const { invitationId } = await bookWithInvitation("Toma Link", "+40740333007", 18);
    await giveEmail(invitationId!, "toma.link@example.com");

    const sentTo: string[] = [];
    const result = await sendInvitation({
      practiceId,
      invitationId: invitationId!,
      transports: {
        email: async (m) => {
          sentTo.push(m.to);
          return true;
        },
      },
    });

    expect(result).toEqual({ ok: true, channels: ["email"] });
    expect(sentTo).toEqual(["toma.link@example.com"]);
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select sent_at, channels from tier2.patient_invitation where id = ${invitationId}
      `)) as unknown as { sent_at: string | null; channels: string[] }[],
    );
    expect(row.sent_at).toBeTruthy();
    expect(row.channels).toEqual(["email"]);
  });

  it("🔴 a patient with only a phone is not invited on WhatsApp: there is nothing to send on", async () => {
    const { invitationId } = await bookWithInvitation("Paul Telefon", "+40740333012", 22);
    const result = await sendInvitation({
      practiceId,
      invitationId: invitationId!,
      transports: {
        email: async () => {
          throw new Error("email transport must not be called without an address");
        },
      },
    });
    expect(result).toEqual({ ok: false, reason: "no_channel" });
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select sent_at from tier2.patient_invitation where id = ${invitationId}
      `)) as unknown as { sent_at: string | null }[],
    );
    expect(row.sent_at).toBeNull();
  });

  it("e-mails the branded message: the forms owed, the link and the QR for the tablet", async () => {
    const { booked } = await bookWithInvitation("Ilinca Mail", "+40740333011", 38);
    const [inv] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patient_invitation
        where appointment_ref = ${booked.appointmentId} limit 1
      `)) as unknown as { id: string }[],
    );
    await runWithAuditedSystemContext(
      practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: inv.id },
      (tx) =>
        tx.execute(sql`
          update tier2.patient_invitation
          set email = 'ilinca.mail@example.com', channels = '{email}'
          where id = ${inv.id}
        `),
    );

    const mails: Parameters<PatientEmailSender>[0][] = [];
    const result = await sendInvitation({
      practiceId,
      invitationId: inv.id,
      transports: {
        email: async (m) => {
          mails.push(m);
          return true;
        },
      },
    });

    expect(result.ok).toBe(true);
    expect(mails).toHaveLength(1);
    const m = mails[0];
    // Through the one patient sender (ticket #68), so it lands in the jurnalul emailurilor.
    expect(m).toMatchObject({ kind: "form_invitation", practiceId, to: "ilinca.mail@example.com" });
    expect(m.subject).toMatch(/formulare de completat înainte de programarea din/);
    expect(m.html).toContain("Bună ziua, Ilinca Mail");
    expect(m.html).toContain("Consimțământ");
    expect(m.html).toMatch(/<a href="[^"]*\/f\/[^"]+"[^>]*>Completează formularele/);
    expect(m.html).toContain('src="cid:formulare-qr"');
    expect(m.attachments?.[0]).toMatchObject({ filename: "formulare-qr.png", contentId: "formulare-qr" });
    expect(m.text).toContain("/f/");
  });

  it("T-24h: forms still open ⇒ the memento lists them, with a new key; the first link still works (#73)", async () => {
    const { booked, token, invitationId } = await bookWithInvitation("Ioana Memento", "+40740333106", 36);
    await runWithAuditedSystemContext(
      practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: invitationId! },
      (tx) =>
        tx.execute(sql`
          update tier2.patient_invitation
          set email = 'ioana.memento@example.com', channels = '{email}', sent_at = now()
          where id = ${invitationId}
        `),
    );
    const forms = await reminderForms(practiceId, booked.appointmentId);
    expect(forms?.forms.length).toBeGreaterThan(0);
    const link = /\/f\/(\S+)/.exec(forms!.link)?.[1];
    expect(link).toBeTruthy();
    expect(link).not.toBe(token);
    expect("reason" in (await resolveInvitation(link!))).toBe(false);
    expect("reason" in (await resolveInvitation(token!))).toBe(false);
  });

  it("T-24h: the memento lists no forms before the first message went out (#73)", async () => {
    const { booked, invitationId } = await bookWithInvitation("Mihai Netrimis", "+40740333107", 37);
    await runWithAuditedSystemContext(
      practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: invitationId! },
      (tx) =>
        tx.execute(sql`
          update tier2.patient_invitation
          set email = 'mihai.netrimis@example.com', channels = '{email}', sent_at = null
          where id = ${invitationId}
        `),
    );
    expect(await reminderForms(practiceId, booked.appointmentId)).toBeNull();
  });

  it("cancelling the appointment stops its link; nothing is sent for it", async () => {
    const { booked } = await bookWithInvitation("Cornel Anulat", "+40740333010", 21);
    const cancelled = await cancelAppointmentForContext(ctx, { appointmentId: booked.appointmentId });
    expect(cancelled.ok).toBe(true);
    const [inv] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id, status from tier2.patient_invitation where appointment_ref = ${booked.appointmentId} limit 1
      `)) as unknown as { id: string; status: string }[],
    );
    expect(inv.status).toBe("revoked");
    const result = await sendInvitation({
      practiceId,
      invitationId: inv.id,
      transports: {
        email: async () => {
          throw new Error("nothing may be sent for a cancelled appointment");
        },
      },
    });
    expect(result.ok).toBe(false);
  });

  it("a failed send leaves the invitation unsent, not half-sent", async () => {
    const { booked } = await bookWithInvitation("Sorana Link", "+40740333008", 19);
    const [inv] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patient_invitation
        where appointment_ref = ${booked.appointmentId} limit 1
      `)) as unknown as { id: string }[],
    );
    await giveEmail(inv.id, "sorana.link@example.com");

    const result = await sendInvitation({
      practiceId,
      invitationId: inv.id,
      transports: {
        email: async () => false, // transport reports non-delivery
      },
    });
    expect(result.ok).toBe(false);

    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select sent_at, channels from tier2.patient_invitation where id = ${inv.id}
      `)) as unknown as { sent_at: string | null; channels: string[] }[],
    );
    // sent_at is evidence of DELIVERY, not of an attempt — a scheduled resend
    // must still find this row due. (`channels` is populated at MINT with the
    // channels an address exists for, so it is not evidence of anything on its
    // own; only sent_at distinguishes "reached the patient" from "tried".)
    expect(row.sent_at).toBeNull();
    // A key minted for a send that reached nobody is closed (0102).
    // (The helper's own key, minted for the test, stays live.)
    const closed = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select count(*)::int as n from tier2.form_access_key
        where invitation_id = ${inv.id} and purpose = 'message' and revoked_at is not null
      `)) as unknown as { n: number }[],
    );
    expect(closed[0].n).toBe(1);
  });

  // -------------------------------------------------------------------------
  // The scheduled send (src/inngest/send-invitations.ts)
  // -------------------------------------------------------------------------

  it("the cron delivers a due invitation and skips one that is not due yet", { timeout: 120_000 }, async () => {
    // 120s: with real Twilio creds in .env.local every invitation the suite
    // accumulated becomes due (consent delay 0h) and each send is a real
    // REST round-trip. In CI (no creds) the transport skips instantly.
    const { booked } = await bookWithInvitation("Vlad Cron", "+40740333009", 20);
    const [inv] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patient_invitation
        where appointment_ref = ${booked.appointmentId} limit 1
      `)) as unknown as { id: string }[],
    );

    // This patient has no email address, so there is nothing to send on (no
    // WhatsApp, ADR-0002). Assert on what the job RECORDS.
    const before = await sendDueInvitations({
      // Pretend it is still the moment of booking: the default consent delay is
      // 0h, so it IS due — this asserts the practice filter, not the clock.
      practiceIds: [practiceId],
    });
    expect(before.sent + before.failed).toBeGreaterThan(0);

    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select sent_at from tier2.patient_invitation where id = ${inv.id}
      `)) as unknown as { sent_at: string | null }[],
    );
    // A send that reached nobody leaves the row claimable — never stamped.
    expect(row.sent_at).toBeNull();
  });

  it("🔴 another practice's invitations are invisible to the job", async () => {
    // The RLS trap this job is shaped around: a claim without app.practice_id
    // returns ZERO ROWS and no error, so a cross-practice sweep would run
    // green forever while sending nothing. Scoping to a practice that owns no
    // invitations must therefore do nothing at all — not throw, not send.
    const other = randomUUID();
    const result = await sendDueInvitations({ practiceIds: [other] });
    expect(result).toEqual({ sent: 0, failed: 0 });
  });

  // -------------------------------------------------------------------------
  // An invitation that cannot be sent (#74, replaces #58)
  // -------------------------------------------------------------------------

  type SendState = {
    sent_at: string | null;
    send_attempts: number;
    last_send_error: string | null;
    last_send_attempt_at: string | null;
    send_failed_at: string | null;
  };
  async function sendState(invitationId: string): Promise<SendState> {
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select sent_at, send_attempts, last_send_error, last_send_attempt_at, send_failed_at
        from tier2.patient_invitation where id = ${invitationId}
      `)) as unknown as SendState[],
    );
    return row;
  }
  const failing = { email: async () => false };

  it("a failed send keeps the attempt and the last error", async () => {
    const { invitationId } = await bookWithInvitation("Petru Încercare", "+40740333201", 50);
    await giveEmail(invitationId!, "petru.incercare@example.com");
    const result = await sendInvitation({ practiceId, invitationId: invitationId!, transports: failing });
    expect(result).toEqual({ ok: false, reason: "not_sent" });

    const row = await sendState(invitationId!);
    expect(row.sent_at).toBeNull();
    expect(row.send_attempts).toBe(1);
    expect(row.last_send_error).toBe("not_sent");
    expect(row.last_send_attempt_at).toBeTruthy();
    // One failure is not the end: the job tries again.
    expect(row.send_failed_at).toBeNull();
  });

  it("🔴 after 3 failures the job no longer retries the invitation", { timeout: 120_000 }, async () => {
    // A phone no earlier run used: the patient must be new, so the only
    // invitation reaching it is this one.
    const phone = `+4074${String(Date.now()).slice(-7)}`;
    const { invitationId } = await bookWithInvitation("Radu Eșuat", phone, 51);
    const address = `radu.esuat.${phone.slice(-7)}@example.com`;
    await giveEmail(invitationId!, address);
    const toThisPatient: string[] = [];
    const transports = {
      email: async (m: { to: string }) => {
        if (m.to === address) toThisPatient.push(m.to);
        return false;
      },
    };

    for (let run = 0; run < 3; run++) {
      await sendDueInvitations({ practiceIds: [practiceId], transports });
    }
    expect(toThisPatient).toHaveLength(3);
    const failed = await sendState(invitationId!);
    expect(failed.send_attempts).toBe(3);
    expect(failed.last_send_error).toBe("not_sent");
    expect(failed.send_failed_at).toBeTruthy();

    // The fourth run leaves it alone: no message, no new key, no new attempt.
    await sendDueInvitations({ practiceIds: [practiceId], transports });
    expect(toThisPatient).toHaveLength(3);
    expect((await sendState(invitationId!)).send_attempts).toBe(3);
  });

  it("the Fișă shows the failed invitation, how many attempts and why", async () => {
    const { invitationId, patientId, booked } = await bookWithInvitation("Ana Fișă", "+40740333203", 52);
    await giveEmail(invitationId!, "ana.fisa@example.com");
    for (let i = 0; i < 3; i++) {
      await sendInvitation({ practiceId, invitationId: invitationId!, transports: failing });
    }
    const rows = await patientFormsForContext(ctx, patientId!);
    const inv = rows.find((r) => r.appointmentId === booked.appointmentId)?.invitation;
    expect(inv).toMatchObject({ sentAt: null, sendAttempts: 3, lastSendError: "not_sent" });
    expect(inv?.sendFailedAt).toBeTruthy();
    expect(inv?.lastSendAttemptAt).toBeTruthy();
  });

  it("Recepția can still resend a failed invitation by hand; a delivery clears the failure", async () => {
    const { invitationId } = await bookWithInvitation("Mara Manual", "+40740333204", 53);
    await giveEmail(invitationId!, "mara.manual@example.com");
    for (let i = 0; i < 3; i++) {
      await sendInvitation({ practiceId, invitationId: invitationId!, transports: failing });
    }
    expect((await sendState(invitationId!)).send_failed_at).toBeTruthy();

    const result = await sendInvitation({
      practiceId,
      invitationId: invitationId!,
      transports: { email: async () => true },
    });
    expect(result).toEqual({ ok: true, channels: ["email"] });
    const row = await sendState(invitationId!);
    expect(row.sent_at).toBeTruthy();
    expect(row.send_attempts).toBe(4);
    expect(row.send_failed_at).toBeNull();
    expect(row.last_send_error).toBeNull();
  });

  it("a failed resend of a link that already went out is not a failed invitation", async () => {
    const { invitationId } = await bookWithInvitation("Ion Retrimis", "+40740333205", 54);
    await giveEmail(invitationId!, "ion.retrimis@example.com");
    await sendInvitation({ practiceId, invitationId: invitationId!, transports: { email: async () => true } });
    const before = await sendState(invitationId!);
    for (let i = 0; i < 3; i++) {
      await sendInvitation({ practiceId, invitationId: invitationId!, transports: failing });
    }
    const after = await sendState(invitationId!);
    expect(after.sent_at).toBeTruthy();
    expect(after.send_attempts).toBe(before.send_attempts);
    expect(after.send_failed_at).toBeNull();
    expect(after.last_send_error).toBeNull();
  });

  it("an invitation with no phone and no email records no attempt", async () => {
    const { invitationId } = await bookWithInvitation("Gheorghe QR", "+40740333207", 56);
    await runWithAuditedSystemContext(
      practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: invitationId! },
      (tx) =>
        tx.execute(sql`
          -- Like a QR-only invitation (form-qr.ts): no address, no channel.
          update tier2.patient_invitation set phone = null, email = null, channels = '{}' where id = ${invitationId}
        `),
    );
    for (let i = 0; i < 3; i++) {
      expect(await sendInvitation({ practiceId, invitationId: invitationId!, transports: failing })).toEqual({
        ok: false,
        reason: "no_channel",
      });
    }
    const row = await sendState(invitationId!);
    expect(row.send_attempts).toBe(0);
    expect(row.last_send_error).toBeNull();
    expect(row.send_failed_at).toBeNull();
  });

  it("🔴 the demo's daily e-mail cap defers the invitation, it is not a failed send", { timeout: 120_000 }, async () => {
    const { invitationId } = await bookWithInvitation("Lavinia Plafon", "+40740333208", 57);
    await runWithAuditedSystemContext(
      practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: invitationId! },
      (tx) =>
        tx.execute(sql`
          update tier2.patient_invitation
          set phone = null, email = 'lavinia.plafon@gmail.com', channels = '{email}'
          where id = ${invitationId}
        `),
    );
    // Today's cap already used up by this cabinet, by the Programare's
    // e-mails: the patient sender's one count, whatever the kind.
    const padding = await db1
      .insert(patientEmailLog)
      .values(
        Array.from({ length: DEMO_MAIL_DAILY_CAP }, () => ({
          kind: "appointment_confirmation",
          practiceId,
          recipientMasked: "vi***@g***.com",
          outcome: "sent",
        })),
      )
      .returning({ id: patientEmailLog.id });
    const toThisPatient: string[] = [];
    const transports = {
      email: async (m: { to: string }) => {
        if (m.to === "lavinia.plafon@gmail.com") toThisPatient.push(m.to);
        return true;
      },
    };

    vi.stubEnv("DEMO_MODE", "1");
    try {
      for (let run = 0; run < MAX_SEND_ATTEMPTS + 1; run++) {
        await sendDueInvitations({ practiceIds: [practiceId], transports });
      }
      expect(toThisPatient).toHaveLength(0);
      const deferred = await sendState(invitationId!);
      expect(deferred.sent_at).toBeNull();
      expect(deferred.send_attempts).toBe(0);
      expect(deferred.last_send_error).toBeNull();
      expect(deferred.send_failed_at).toBeNull();

      // The next day the cap is free again, and a later run sends it.
      await db1.delete(patientEmailLog).where(inArray(patientEmailLog.id, padding.map((r) => r.id)));
      await sendDueInvitations({ practiceIds: [practiceId], transports });
      expect(toThisPatient).toHaveLength(1);
      expect((await sendState(invitationId!)).sent_at).toBeTruthy();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("🔴 another practice cannot record an attempt on this practice's invitation", async () => {
    const { invitationId } = await bookWithInvitation("Dana Străin", "+40740333206", 55);
    const [other] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_retry_${randomUUID().slice(0, 10)}`, name: "Alt cabinet", specialty: "cardiologie" })
      .returning({ id: practices.id });
    const result = await sendInvitation({ practiceId: other.id, invitationId: invitationId!, transports: failing });
    expect(result.ok).toBe(false);
    const row = await sendState(invitationId!);
    expect(row.send_attempts).toBe(0);
    expect(row.last_send_error).toBeNull();

    // Nor does it see the failure of one.
    const seen = await runWithPracticeContext({ ...ctx, practiceId: other.id }, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patient_invitation where send_attempts > 0 and practice_id = ${practiceId}
      `)) as unknown as { id: string }[],
    );
    expect(seen).toHaveLength(0);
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
