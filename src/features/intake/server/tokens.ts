// Pre-visit intake core (TASK-055). Plain server module — createIntakeToken
// and pendingIntakeUrl are server-internal (booking confirmation, reminder
// nudge); submitIntake/loadIntakeForm are re-exported as actions for the page.

import { randomBytes } from "node:crypto";

import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";

import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { buildFormValuesSchema } from "@/features/forms/values";
import { persistSubmission } from "@/features/forms/server/submit";
import { recordFormCompleted } from "@/features/notifications/server/center";
import { intakeUrl } from "@/features/intake/url";
import { readConsentSigner } from "@/features/patients/server/messageSubject";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  intakeTokens,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Pre-visit intake (TASK-055). Single-use, rate-limited token → structured
// submission validated against the visit-type's published intake schema →
// tier2.intake_responses under the audited system context. Structured inputs
// only (the schema decides): no free-form AI interpretation of symptoms.

const MAX_ATTEMPTS = 5;

// Issue a single-use token for an appointment's intake form. Called by the
// booking-confirmation path (TASK-056). Returns null when the visit type has
// no published intake template — there is simply nothing to fill.
export async function createIntakeToken(
  appointmentId: string,
): Promise<{ token: string } | null> {
  const [appt] = await db1
    .select({ visitTypeId: appointments.visitTypeId, endsAt: appointments.endsAt })
    .from(appointments)
    .where(eq(appointments.id, appointmentId))
    .limit(1);
  if (!appt) return null;

  const [vt] = await db1
    .select({ intakeTemplateId: visitTypes.intakeTemplateId })
    .from(visitTypes)
    .where(eq(visitTypes.id, appt.visitTypeId))
    .limit(1);
  if (!vt?.intakeTemplateId) return null;

  const [tmpl] = await db1
    .select({ currentVersion: formTemplates.currentVersion })
    .from(formTemplates)
    .where(eq(formTemplates.id, vt.intakeTemplateId))
    .limit(1);
  if (!tmpl || tmpl.currentVersion === 0) return null; // no published intake form

  const [ver] = await db1
    .select({ id: formTemplateVersions.id })
    .from(formTemplateVersions)
    .where(
      and(
        eq(formTemplateVersions.templateId, vt.intakeTemplateId),
        eq(formTemplateVersions.version, tmpl.currentVersion),
      ),
    )
    .limit(1);
  if (!ver) return null;

  const token = randomBytes(24).toString("base64url");
  // Fillable until 2h after the visit ends; re-issuing resets usage/attempts.
  const expiresAt = new Date(appt.endsAt.getTime() + 2 * 60 * 60 * 1000);

  await db1
    .insert(intakeTokens)
    .values({ token, appointmentId, templateVersionId: ver.id, expiresAt })
    .onConflictDoUpdate({
      target: intakeTokens.appointmentId,
      set: { token, templateVersionId: ver.id, expiresAt, usedAt: null, attempts: 0 },
    });

  return { token };
}

export type IntakeLoad =
  | { ok: true; schema: FormSchema }
  | { ok: false; reason: "invalid" | "expired" | "used" | "rate_limited" };

// Read-only load for the page render — never burns an attempt (a patient
// opening the link repeatedly must not lock themselves out).
export async function loadIntakeForm(token: string): Promise<IntakeLoad> {
  const row = await lookupToken(token);
  if (!row) return { ok: false, reason: "invalid" };
  if (row.usedAt) return { ok: false, reason: "used" };
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "rate_limited" };

  const schema = await loadSchema(row.templateVersionId);
  if (!schema) return { ok: false, reason: "invalid" };
  return { ok: true, schema };
}

export type IntakeSubmit =
  | { ok: true }
  | {
      ok: false;
      reason: "invalid" | "expired" | "used" | "rate_limited" | "validation";
    };

export async function submitIntake(
  token: string,
  values: unknown,
): Promise<IntakeSubmit> {
  // Atomic claim: bump attempts AND gate single-use / expiry / rate-limit in
  // ONE conditional UPDATE, so concurrent submits can't both pass.
  const [claimed] = await db1
    .update(intakeTokens)
    .set({ attempts: sql`${intakeTokens.attempts} + 1` })
    .where(
      and(
        eq(intakeTokens.token, token),
        isNull(intakeTokens.usedAt),
        gt(intakeTokens.expiresAt, new Date()),
        lt(intakeTokens.attempts, MAX_ATTEMPTS),
      ),
    )
    .returning({
      appointmentId: intakeTokens.appointmentId,
      templateVersionId: intakeTokens.templateVersionId,
    });

  if (!claimed) {
    const row = await lookupToken(token);
    if (!row) return { ok: false, reason: "invalid" };
    if (row.usedAt) return { ok: false, reason: "used" };
    if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
    return { ok: false, reason: "rate_limited" };
  }

  const schema = await loadSchema(claimed.templateVersionId);
  if (!schema) return { ok: false, reason: "invalid" };

  const parsed = buildFormValuesSchema(schema).safeParse(values);
  if (!parsed.success) return { ok: false, reason: "validation" };

  const [appt] = await db1
    .select({
      practiceId: appointments.practiceId,
      patientRef: appointments.patientRef,
      // The treating physician, so a red-flag task is clinically scoped to
      // them rather than visible to every physician in the practice.
      physicianId: appointments.physicianId,
    })
    .from(appointments)
    .where(eq(appointments.id, claimed.appointmentId))
    .limit(1);
  if (!appt) return { ok: false, reason: "invalid" };

  // The write and everything that must follow it live in one shared place
  // (features/forms/server/submit.ts) so the link and kiosk surfaces cannot
  // acquire a copy that silently skips the declaration projection or the
  // red-flag escalation.
  const persisted = await persistSubmission({
    practiceId: appt.practiceId,
    patientId: appt.patientRef,
    physicianId: appt.physicianId,
    appointmentRef: claimed.appointmentId,
    templateVersionId: claimed.templateVersionId,
    schema,
    values: parsed.data,
    context: { kind: "intake", refId: claimed.appointmentId },
  });

  if (!persisted.ok) {
    // Already submitted (unique violation) — treat the token as consumed.
    if (persisted.reason === "duplicate") {
      await db1
        .update(intakeTokens)
        .set({ usedAt: new Date() })
        .where(eq(intakeTokens.token, token));
      return { ok: false, reason: "used" };
    }
    return { ok: false, reason: "validation" };
  }

  await db1
    .update(intakeTokens)
    .set({ usedAt: new Date() })
    .where(eq(intakeTokens.token, token));

  await closeMatchingAssignment(appt.practiceId, claimed.appointmentId, claimed.templateVersionId, appt.patientRef);

  // The cabinet's bell (#180). Best-effort.
  if (appt.patientRef) {
    await recordFormCompleted({
      practiceId: appt.practiceId,
      physicianId: appt.physicianId,
      patientId: appt.patientRef,
      form: { templateVersionId: claimed.templateVersionId },
    });
  }

  return { ok: true };
}

/**
 * A legacy /intake link answered the same questionnaire the appointment's
 * invitation asks for: close that assignment too, or readiness keeps saying
 * "de completat" and the invitation asks the patient a second time.
 * Best-effort: the answers are already stored.
 */
async function closeMatchingAssignment(
  practiceId: string,
  appointmentId: string,
  templateVersionId: string,
  patientId: string | null,
) {
  try {
    // A minor's questionnaire is filled by the Aparținător (#46).
    const completedBy = patientId ? (await readConsentSigner(practiceId, patientId)).signedBy : "patient";
    const [version] = await db1
      .select({ templateId: formTemplateVersions.templateId })
      .from(formTemplateVersions)
      .where(eq(formTemplateVersions.id, templateVersionId))
      .limit(1);
    if (!version) return;
    await runWithAuditedSystemContext(
      practiceId,
      { action: "form_assignment.write", resourceTable: "tier2.form_assignment", resourceId: appointmentId },
      (tx) =>
        tx.execute(sql`
          update tier2.form_assignment
          set status = 'completed', completed_at = now(), completed_by = ${completedBy},
              channel = 'link', updated_at = now()
          where appointment_ref = ${appointmentId}
            and form_template_ref = ${version.templateId}
            and status in ('pending', 'in_progress')
            and not in_office_only
        `),
    );
  } catch (err) {
    console.error("[intake] closing the matching assignment failed:", err instanceof Error ? err.message : err);
  }
}

// The intake link for an appointment IF a token exists and is still fillable
// (not submitted, not expired). Reads tier1 only (non-PHI) — used by the
// booking confirmation and the T-24h reminder nudge. Returns null when there's
// no pending intake, so callers simply omit the nudge.
export async function pendingIntakeUrl(appointmentId: string): Promise<string | null> {
  const [row] = await db1
    .select({
      token: intakeTokens.token,
      usedAt: intakeTokens.usedAt,
      expiresAt: intakeTokens.expiresAt,
    })
    .from(intakeTokens)
    .where(eq(intakeTokens.appointmentId, appointmentId))
    .limit(1);
  if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) return null;
  return intakeUrl(row.token);
}

async function lookupToken(token: string) {
  const [row] = await db1
    .select({
      appointmentId: intakeTokens.appointmentId,
      templateVersionId: intakeTokens.templateVersionId,
      expiresAt: intakeTokens.expiresAt,
      usedAt: intakeTokens.usedAt,
      attempts: intakeTokens.attempts,
    })
    .from(intakeTokens)
    .where(eq(intakeTokens.token, token))
    .limit(1);
  return row ?? null;
}

async function loadSchema(templateVersionId: string): Promise<FormSchema | null> {
  const [ver] = await db1
    .select({ schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .where(eq(formTemplateVersions.id, templateVersionId))
    .limit(1);
  if (!ver) return null;
  const parsed = parseFormSchema(ver.schema);
  return parsed.success ? parsed.data : null;
}
