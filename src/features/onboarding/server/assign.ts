import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { and, eq, inArray, sql } from "drizzle-orm";

import {
  computeAssignments,
  type AssignmentReason,
  type ConsentState,
  type EngineFacts,
  type EngineResult,
} from "@/features/onboarding/rules";
import { resolveStarter } from "@/features/platform/server/formTemplates";
import { dispatchSettingsFrom } from "@/features/onboarding/dispatch-settings";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  practices,
  appointments,
  formTemplates,
  visitTypes,
} from "@/lib/db/tier1/schema";

// The assignment engine, server half (W9, spec §6.4). Resolves audit X-4.
//
// ── WHERE THIS RUNS, AND WHY THAT IS THE WHOLE FIX ─────────────────────────
// X-4: intake tokens were issued on the WhatsApp/voice path only, so
// staff- and assistant-booked appointments silently never received one.
// Nothing errored — the patient just never got a form.
//
// The fix is placement, not logic. This runs inside
// bookAppointmentForContext, which is the SINGLE write funnel all three policy
// layers already call (schedule/server/actions.ts:57,
// reception/server/staging.ts:196, assistant/server/confirmActions.ts:85). A
// fourth booking channel added tomorrow inherits assignment by construction,
// because it cannot create an appointment without going through the funnel.
//
// Calling assignForAppointment from three places instead would be the same bug
// with more call sites.
//
// ── ⚠️ IT MUST NEVER FAIL A BOOKING ────────────────────────────────────────
// A patient standing at the front desk has an appointment; whether the
// platform managed to compute their paperwork is not their problem. Every call
// site wraps this and logs — the same discipline the intake declaration
// projection and the red-flag escalation use. The appointment row is the
// source of truth and assignments are derivable from it, so a failure here is
// recoverable. A refused booking is not.

const DEFAULT_REFRESH_INTERVAL_DAYS = 365;

export type AssignmentOutcome = EngineResult & {
  /** Rows actually written. Lower than `assignments` when some already existed. */
  written: number;
  invitationToken: string | null;
};

/**
 * Compute and persist what a patient owes for an appointment.
 *
 * Idempotent: the UNIQUE (appointment_ref, form_template_ref, reason)
 * constraint plus ON CONFLICT DO NOTHING means re-running on a reschedule adds
 * only what is genuinely new. §6.4 says the engine runs "when an appointment
 * is created or its type changes, and again on a schedule before the visit" —
 * three triggers, so it has to be safe to repeat.
 */
export async function assignForAppointment(input: {
  practiceId: string;
  appointmentId: string;
  patientId: string;
  /** Collected at booking (§6.2). Drives which invitation channels are usable. */
  contact?: { phone?: string | null; email?: string | null };
  /**
   * «Trimite formularele» (spec #1, D4): false assigns the forms (they are
   * completed at the cabinet, by QR or tablet) but sends no invitation.
   */
  invite?: boolean;
}): Promise<AssignmentOutcome> {
  const facts = await gatherFacts(input);
  const result = computeAssignments(facts);

  let written = 0;
  let invitationToken: string | null = null;

  await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "form_assignment.write",
      resourceTable: "tier2.form_assignment",
      resourceId: input.appointmentId,
      patientId: input.patientId,
    },
    async (tx) => {
      const [appt] = await db1
        .select({ startsAt: appointments.startsAt })
        .from(appointments)
        .where(eq(appointments.id, input.appointmentId))
        .limit(1);
      // ⚠️ ISO STRING, not a Date. postgres.js binds a Date instance as a raw
      // parameter and throws ERR_INVALID_ARG_TYPE — and because this whole
      // function is called best-effort from the booking funnel, that throw
      // would have been swallowed into a log line and every assignment would
      // have silently failed to write. Which is X-4 again, one layer down.
      const dueAt = appt?.startsAt ? new Date(appt.startsAt).toISOString() : null;

      for (const decision of result.assignments) {
        const template = await resolvePracticeTemplate(
          input.practiceId,
          decision.templateKey,
        );
        // A decision pointing at a template this practice has not adopted is
        // skipped rather than guessed at. Assigning a form that does not exist
        // would give the patient a broken link, which is worse than a form
        // they were not asked for.
        if (!template) continue;

        const inserted = (await tx.execute(sql`
          insert into tier2.form_assignment
            (patient_id, practice_id, appointment_ref, form_template_ref,
             form_template_version, required, reason, in_office_only,
             is_consent, due_at)
          values (${input.patientId}, ${input.practiceId}, ${input.appointmentId},
                  ${template.id}, ${template.version}, ${decision.required},
                  ${decision.reason}, ${decision.inOfficeOnly},
                  ${template.kind === "consent"}, ${dueAt}::timestamptz)
          on conflict (appointment_ref, form_template_ref, reason) do nothing
          returning id
        `)) as unknown as { id: string }[];
        written += inserted.length;
      }

      // §6.2: the invitation carries a single-use expiring token and goes out
      // on BOTH channels. Only issued when there is something to complete —
      // §6.3's "silence is the correct behaviour".
      if (result.assignments.length > 0 && input.invite !== false) {
        invitationToken = await issueInvitation(tx, {
          practiceId: input.practiceId,
          patientId: input.patientId,
          appointmentId: input.appointmentId,
          contact: input.contact,
        });
      }
    },
  );

  return { ...result, written, invitationToken };
}

// ---------------------------------------------------------------------------
// Facts
// ---------------------------------------------------------------------------

async function gatherFacts(input: {
  practiceId: string;
  appointmentId: string;
  patientId: string;
}): Promise<EngineFacts> {
  const [appt] = await db1
    .select({ visitTypeId: appointments.visitTypeId })
    .from(appointments)
    .where(eq(appointments.id, input.appointmentId))
    .limit(1);

  const visitTypeIntakeKey = appt?.visitTypeId
    ? await intakeKeyForVisitType(input.practiceId, appt.visitTypeId)
    : null;

  const clinical = await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "patient.read",
      resourceTable: "tier2.patients",
      resourceId: input.patientId,
      patientId: input.patientId,
    },
    async (tx) => {
      const patients = (await tx.execute(sql`
        select clerk_user_id, date_of_birth
        from tier2.patients where id = ${input.patientId}
      `)) as unknown as {
        clerk_user_id: string | null;
        date_of_birth: string | Date | null;
      }[];

      // ⚠️ Every consent row for this patient at this practice, NOT just the
      // latest per kind. A patient who granted, revoked, then granted again
      // has three rows, and picking one arbitrarily is how "revoked" gets
      // mis-read as "valid" — or worse, the reverse.
      const consents = (await tx.execute(sql`
        select kind, granted_at, revoked_at, form_template_version_id
        from tier2.consents
        where patient_id = ${input.patientId} and practice_id = ${input.practiceId}
        order by granted_at desc
      `)) as unknown as {
        kind: string;
        granted_at: string | Date;
        revoked_at: string | Date | null;
        form_template_version_id: string | null;
      }[];

      const visits = (await tx.execute(sql`
        select count(*)::int as n from tier2.visits
        where patient_id = ${input.patientId} and practice_id = ${input.practiceId}
          and status <> 'aborted'
      `)) as unknown as { n: number }[];

      return { patient: patients[0], consents, visitCount: visits[0]?.n ?? 0 };
    },
  );

  // «Seen before» = a visit recorded by the scribe OR an earlier appointment
  // that was not cancelled. Visits alone made every patient of a cabinet that
  // does not use the scribe look new at every booking.
  const [earlier] = (await db1.execute(sql`
    select count(*)::int as n from tier1.appointments
    where practice_id = ${input.practiceId}
      and patient_ref = ${input.patientId}
      and id <> ${input.appointmentId}
      and starts_at < now()
      and status not in ('cancelled')
  `)) as unknown as { n: number }[];

  return {
    hasAccount: Boolean(clinical?.patient?.clerk_user_id),
    firstVisitAtPractice: (clinical?.visitCount ?? 0) === 0 && (earlier?.n ?? 0) === 0,
    consents: foldConsents(clinical?.consents ?? []),
    visitTypeIntakeKey,
    // [UNKNOWN — needs verification] The periodic refresh interval is a
    // practice setting §6.4 assumes and no table stores. Defaulted to a year
    // and NOT invented as a column: adding one now would ship a setting no UI
    // sets and no practice has chosen, which is the dead-column pattern the
    // audit's own dead-code report warns about (tier1 siui_status).
    daysSinceCumulativeRefresh: null,
    refreshIntervalDays: DEFAULT_REFRESH_INTERVAL_DAYS,
    isMinor: isMinor(clinical?.patient?.date_of_birth ?? null),
  };
}

/**
 * Fold a patient's consent history into one state per kind.
 *
 * ⚠️ THE ORDER OF THESE CHECKS IS THE RULE. Rows arrive newest-first, and the
 * NEWEST row for a kind decides — a revocation followed by a fresh grant means
 * valid, and a grant followed by a revocation means revoked. Reading "any
 * granted row exists" would make revocation invisible.
 */
export function foldConsents(
  rows: {
    kind: string;
    granted_at: string | Date;
    revoked_at: string | Date | null;
    form_template_version_id: string | null;
  }[],
  activeVersionByKind: Record<string, string> = {},
): Record<string, ConsentState> {
  const byKind: Record<string, ConsentState> = {};
  for (const row of rows) {
    // Newest-first: the first row seen for a kind is the decisive one.
    if (byKind[row.kind]) continue;
    if (row.revoked_at) {
      byKind[row.kind] = {
        kind: "revoked",
        revokedAt: new Date(row.revoked_at).toISOString(),
      };
      continue;
    }
    const activeVersion = activeVersionByKind[row.kind];
    if (
      activeVersion &&
      row.form_template_version_id &&
      row.form_template_version_id !== activeVersion
    ) {
      byKind[row.kind] = { kind: "superseded" };
      continue;
    }
    byKind[row.kind] = { kind: "valid" };
  }
  return byKind;
}

function isMinor(dob: string | Date | null): boolean {
  if (!dob) return false;
  const born = new Date(dob);
  if (Number.isNaN(born.getTime())) return false;
  const eighteen = new Date(born);
  eighteen.setFullYear(eighteen.getFullYear() + 18);
  return eighteen.getTime() > Date.now();
}

async function intakeKeyForVisitType(
  practiceId: string,
  visitTypeId: string,
): Promise<string | null> {
  const [row] = await db1
    .select({ intakeTemplateId: visitTypes.intakeTemplateId })
    .from(visitTypes)
    .where(and(eq(visitTypes.id, visitTypeId), eq(visitTypes.practiceId, practiceId)))
    .limit(1);
  if (!row?.intakeTemplateId) return null;
  const [tpl] = await db1
    .select({ sourceStarterKey: formTemplates.sourceStarterKey })
    .from(formTemplates)
    .where(eq(formTemplates.id, row.intakeTemplateId))
    .limit(1);
  if (!tpl) return null;
  // A questionnaire the cabinet built itself has no starter key; before
  // this it was never assigned and only the legacy /intake link carried it.
  return tpl.sourceStarterKey ?? templateKey(row.intakeTemplateId);
}

/** A rule key that names one practice template directly (no starter). */
const TEMPLATE_KEY_PREFIX = "template:";
const templateKey = (templateId: string) => `${TEMPLATE_KEY_PREFIX}${templateId}`;

/**
 * The practice's own active template for a starter key.
 *
 * ⚠️ Resolves the PRACTICE's fork, never the platform artefact. An assignment
 * must point at the form the patient will actually fill, and W8 made that a
 * fork whose schema the practice may legitimately have extended. Pointing at
 * the platform row would hand the patient a form their practice does not use.
 */
async function resolvePracticeTemplate(
  practiceId: string,
  starterKey: string,
): Promise<{ id: string; version: number; kind: string } | null> {
  if (starterKey.startsWith(TEMPLATE_KEY_PREFIX)) {
    const [own] = await db1
      .select({ id: formTemplates.id, version: formTemplates.currentVersion, kind: formTemplates.kind })
      .from(formTemplates)
      .where(
        and(
          eq(formTemplates.id, starterKey.slice(TEMPLATE_KEY_PREFIX.length)),
          eq(formTemplates.practiceId, practiceId),
          eq(formTemplates.status, "active"),
        ),
      )
      .limit(1);
    return own && own.version > 0 ? own : null;
  }
  const [fork] = await db1
    .select({
      id: formTemplates.id,
      version: formTemplates.currentVersion,
      // 🔴 W11: drives form_assignment.is_consent, which is what makes
      // "assisted completion never applies to consent" (§6.5) enforceable by
      // a CHECK constraint — a constraint cannot join to another table.
      kind: formTemplates.kind,
    })
    .from(formTemplates)
    .where(
      and(
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.sourceStarterKey, starterKey),
        eq(formTemplates.status, "active"),
      ),
    )
    .limit(1);
  // currentVersion 0 means never published — an unpublished draft is not
  // something to send a patient.
  if (fork && fork.version > 0) return fork;

  // No fork of that key. The starter still has to EXIST for this to be a
  // meaningful skip rather than a typo in the rules table.
  const starter = await resolveStarter(starterKey);
  if (!starter) {
    console.warn(`[assign] rules reference unknown starter key "${starterKey}"`);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Invitation
// ---------------------------------------------------------------------------

/**
 * Issue the single-use expiring invitation (§6.2, §6.6).
 *
 * ⚠️ THE TOKEN IS RETURNED ONCE AND STORED HASHED. A database leak must not
 * hand over live invitation links — each grants access to a named person's own
 * record. The caller sends it; nothing can read it back afterwards.
 */
async function issueInvitation(
  tx: Parameters<Parameters<typeof runWithAuditedSystemContext>[2]>[0],
  input: {
    practiceId: string;
    patientId: string;
    appointmentId: string;
    contact?: { phone?: string | null; email?: string | null };
  },
): Promise<string | null> {
  const existing = (await tx.execute(sql`
    select id from tier2.patient_invitation
    where appointment_ref = ${input.appointmentId}
      and status in ('sent', 'opened')
      and expires_at > now()
    limit 1
  `)) as unknown as { id: string }[];
  // Re-running the engine must not mint a second live token for the same
  // appointment — two working links to one record is one more than intended.
  if (existing.length > 0) return null;

  // `<practiceId>.<secret>`: tier2 is FORCE-RLS, so the reader needs the
  // practice BEFORE it can read the row that holds it. The hash covers the
  // whole string, so a forged prefix never matches (invitation.ts explains it).
  const token = `${input.practiceId}.${randomBytes(32).toString("base64url")}`;
  const tokenHash = createHash("sha256").update(token).digest("hex");

  // Contact falls back to the PATIENT ROW, not just what the caller passed.
  // The booking funnel only ever passes { phone } (appointments.ts), so before
  // this the email channel was unreachable by construction: `channels` could
  // never contain 'email', and the CHECK constraint that guards it never had
  // anything to guard. A patient who gave their email to the front desk months
  // ago should still be reachable by it. A minor's goes to the Aparținător's
  // own email when the Fișă has one (0121).
  const stored = (await tx.execute(sql`
    select phone, message_email as email from tier2.patients where id = ${input.patientId}
  `)) as unknown as { phone: string | null; email: string | null }[];
  const phone = input.contact?.phone ?? stored[0]?.phone ?? null;
  const email = input.contact?.email ?? stored[0]?.email ?? null;

  // E-mail is the only channel (ADR-0002; 0119 refuses a new 'whatsapp'). A
  // patient with only a phone still gets the invitation, with no channel: the
  // Recepția AI's form step can take the e-mail on the call and re-route it
  // (reception/server/formStep.ts), and the sender skips it until then.
  if (!phone && !email) return null;
  const channels = email ? ["email"] : [];

  // How long the link stays usable is the practice's call (Recepție →
  // Trimiterea formularelor). Read per invitation rather than cached: a
  // cabinet that shortens it should affect the next link, not the next deploy.
  const [practiceRow] = await db1
    .select({ settings: practices.settings })
    .from(practices)
    .where(eq(practices.id, input.practiceId))
    .limit(1);
  const ttlDays = dispatchSettingsFrom(practiceRow?.settings).invitationTtlDays;
  const expires = new Date(Date.now() + ttlDays * 86_400_000);
  await tx.execute(sql`
    insert into tier2.patient_invitation
      (patient_id, practice_id, appointment_ref, phone, email, token_hash,
       channels, expires_at)
    values (${input.patientId}, ${input.practiceId}, ${input.appointmentId},
            ${phone}, ${email}, ${tokenHash},
            ${sql.raw(`ARRAY[${channels.map((c) => `'${c}'`).join(",")}]::text[]`)},
            ${expires.toISOString()}::timestamptz)
  `);
  return token;
}

// ---------------------------------------------------------------------------
// The front-desk readiness view (§6.4's last line)
// ---------------------------------------------------------------------------

export type ReadinessRow = {
  appointmentRef: string;
  patientId: string;
  pending: number;
  inOfficeOnly: number;
  total: number;
};

/**
 * "Who is ready, who is not" for a set of appointments.
 *
 * Practice-scoped, matching the 0069 policy: this is the front desk's job, and
 * an assignment names a FORM, never an answer.
 */
export async function readinessForAppointments(
  practiceId: string,
  appointmentIds: string[],
): Promise<ReadinessRow[]> {
  if (appointmentIds.length === 0) return [];
  return runWithAuditedSystemContext(
    practiceId,
    { action: "form_assignment.read", resourceTable: "tier2.form_assignment" },
    async (tx) =>
      (await tx.execute(sql`
        select appointment_ref, patient_id,
               count(*) filter (where status not in ('completed', 'waived')) as pending,
               count(*) filter (where in_office_only and status <> 'completed') as in_office_only,
               count(*) as total
        from tier2.form_assignment
        where practice_id = ${practiceId}
          and appointment_ref in (${sql.join(
            appointmentIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
        group by appointment_ref, patient_id
      `)) as unknown as ReadinessRow[],
  ).then((rows) =>
    (rows ?? []).map((r) => ({
      appointmentRef: (r as never as { appointment_ref: string }).appointment_ref,
      patientId: (r as never as { patient_id: string }).patient_id,
      pending: Number(r.pending),
      inOfficeOnly: Number(r.inOfficeOnly ?? (r as never as { in_office_only: number }).in_office_only),
      total: Number(r.total),
    })),
  );
}

export type OutstandingForm = {
  id: string;
  formName: string;
  reason: AssignmentReason;
  status: string;
  required: boolean;
  /** 🔴 Law 46/2003 — cannot be completed remotely; chasing the patient will
   *  not clear it. The front desk needs this distinct from "pending". */
  inOfficeOnly: boolean;
  isConsent: boolean;
  dueAt: string | null;
  /** When it was completed (or waived), for the dialog's done list (#106). */
  completedAt: string | null;
};

/**
 * The forms one appointment is still waiting on, by name.
 *
 * ⚠️ readinessForAppointments returns COUNTS. A front desk told "3 pending"
 * cannot act — they need to know it is the recording consent (which no amount
 * of chasing will clear remotely) rather than three intake questionnaires.
 * This is the drill-in behind the badge.
 *
 * The template NAME lives in tier1 and the assignment in tier2, so this is two
 * queries rather than a join — the schemas are separated by design and the
 * tier2 worker role cannot read tier1 (0001:97-102).
 */
export async function outstandingFormsForAppointment(
  practiceId: string,
  appointmentId: string,
): Promise<OutstandingForm[]> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    {
      action: "form_assignment.read",
      resourceTable: "tier2.form_assignment",
      resourceId: appointmentId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, form_template_ref, reason, status, required,
               in_office_only, is_consent, due_at, coalesce(completed_at, updated_at) as completed_at
        from tier2.form_assignment
        where practice_id = ${practiceId}
          and appointment_ref = ${appointmentId}
        order by
          -- In-office-only first: it is the one the front desk must act on in
          -- person, and burying it under three chaseable intakes is how it
          -- gets missed on the day.
          in_office_only desc,
          required desc,
          assigned_at
      `)) as unknown as {
        id: string;
        form_template_ref: string;
        reason: AssignmentReason;
        status: string;
        required: boolean;
        in_office_only: boolean;
        is_consent: boolean;
        due_at: string | Date | null;
        completed_at: string | Date | null;
      }[],
  );
  if (!rows || rows.length === 0) return [];

  const names = await templateNames([
    ...new Set(rows.map((r) => r.form_template_ref)),
  ]);
  return rows.map((r) => ({
    id: r.id,
    formName: names.get(r.form_template_ref) ?? "Formular",
    reason: r.reason,
    status: r.status,
    required: r.required,
    inOfficeOnly: r.in_office_only,
    isConsent: r.is_consent,
    dueAt: r.due_at ? new Date(r.due_at).toISOString() : null,
    completedAt:
      (r.status === "completed" || r.status === "waived") && r.completed_at
        ? new Date(r.completed_at).toISOString()
        : null,
  }));
}

async function templateNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db1
    .select({ id: formTemplates.id, name: formTemplates.name })
    .from(formTemplates)
    .where(inArray(formTemplates.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
}
