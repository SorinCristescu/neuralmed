import "server-only";

import { recordFormCompleted } from "@/features/notifications/server/center";
import { sql } from "drizzle-orm";

import { afterSubmission, submittedValues } from "@/features/forms/server/submit";
import {
  pinForms,
  prepareAssignmentSubmission,
  type AssignmentRow,
  type PinnedForm,
  type PrepareFailure,
} from "@/features/onboarding/server/assignment-forms";
import { recordConsent } from "@/features/onboarding/server/consent-record";
import { guardianDeclaration } from "@/features/patients/consentSigner";
import { readWhoFills } from "@/features/patients/server/messageSubject";
import { runWithAuditedPatientContext, runWithAuditedPortalAccount, runWithAuditedSystemContext, type PatientPortalContext } from "@/lib/db/session";

// The forms in the patient portal (ticket #88): what the account's Pacienți
// still owe (the holder's and those of the Persoane în grijă), per
// Programare, filled in the portal.
//
// Read AND written in the account's own RLS context (0069 select, 0123 insert
// and update): the database refuses an assignment that is not the account's,
// already done, or signed only at the cabinet. The checks before a write and
// the tail after it are the e-mail link's own (onboarding/assignment-forms,
// forms/submit), so a form filled here becomes the same record: the answers,
// the consent (method «portal»), the declarations projected, the red flags
// escalated.

type OpenAssignment = AssignmentRow & { patient_id: string; practice_id: string; appointment_ref: string };

/** The account's open forms, at every cabinet, through the portal's RLS. */
async function openAssignments(ctx: PatientPortalContext): Promise<OpenAssignment[]> {
  const rows = await runWithAuditedPortalAccount(
    ctx,
    { action: "form_assignment.read", resourceTable: "tier2.form_assignment" },
    async (tx, people) =>
      (await tx.execute(sql`
        select id, patient_id, practice_id, appointment_ref, form_template_ref, form_template_version,
               is_consent, required, in_office_only, status
        from tier2.form_assignment
        where patient_id = any(${`{${people.map((p) => p.id).join(",")}}`}::uuid[])
          and status in ('pending', 'in_progress')
          and appointment_ref is not null
        order by is_consent desc, assigned_at
      `)) as unknown as OpenAssignment[],
  );
  return rows ?? [];
}

/** What each Programare still owes: to fill here, and to sign at the cabinet. */
export type PortalFormsDue = { appointmentId: string; patientId: string; toFill: number; atCabinet: number };

export async function portalFormsDue(ctx: PatientPortalContext): Promise<PortalFormsDue[]> {
  const due = new Map<string, PortalFormsDue>();
  for (const a of await openAssignments(ctx)) {
    const row = due.get(a.appointment_ref) ?? { appointmentId: a.appointment_ref, patientId: a.patient_id, toFill: 0, atCabinet: 0 };
    if (a.in_office_only) row.atCabinet += 1;
    else row.toFill += 1;
    due.set(a.appointment_ref, row);
  }
  return [...due.values()];
}

export type PortalAppointmentForms = {
  forms: PinnedForm[];
  inOffice: string[];
  /** A minor (or a patient with an Aparținător): the child's first name. */
  forChild: string | null;
  /** What the Aparținător ticks before signing a consent (#46). */
  guardianDeclaration: string | null;
};

/** The forms one Programare of the account still owes; null when it is not the account's. */
export async function portalFormsForAppointment(
  ctx: PatientPortalContext,
  appointmentId: string,
): Promise<PortalAppointmentForms | null> {
  const rows = (await openAssignments(ctx)).filter((a) => a.appointment_ref === appointmentId);
  if (rows.length === 0) return { forms: [], inOffice: [], forChild: null, guardianDeclaration: null };
  const { forms, inOffice } = await pinForms(rows);
  const who = await readWhoFills(rows[0].practice_id, rows[0].patient_id);
  return { forms, inOffice, forChild: who.forChild, guardianDeclaration: guardianDeclaration(who.signer) };
}

export type PortalFormResult =
  | { ok: true; remaining: number }
  | { ok: false; reason: PrepareFailure | "validation" };

export async function submitPortalForm(
  ctx: PatientPortalContext,
  assignmentId: string,
  rawValues: unknown,
  opts: { guardianDeclared?: boolean } = {},
): Promise<PortalFormResult> {
  // Only an open form of the account's own Pacienți; anything else answers
  // like a form that does not exist.
  const target = (await openAssignments(ctx)).find((a) => a.id === assignmentId);
  if (!target) return { ok: false, reason: "invalid" };

  const ready = await prepareAssignmentSubmission({
    practiceId: target.practice_id,
    patientId: target.patient_id,
    target,
    guardianDeclared: opts.guardianDeclared,
  });
  if (!ready.ok) return { ok: false, reason: ready.reason };
  const { version, consentKind, signer, appointmentRef, physicianId } = ready.prepared;

  const values = submittedValues(version.schema, rawValues);
  if (!values) return { ok: false, reason: "validation" };

  // The answers, the completion and the consent in ONE transaction, in the
  // account's own context: RLS (0123, 0073) refuses anything not its own.
  try {
    const written = await runWithAuditedPatientContext(
      ctx,
      { action: "form_assignment.write", resourceTable: "tier2.form_assignment", resourceId: target.id },
      async (tx) => {
        await tx.execute(sql`
          insert into tier2.intake_responses (practice_id, appointment_ref, assignment_ref, template_version_id, responses)
          values (${target.practice_id}::uuid, ${appointmentRef}::uuid, ${target.id}::uuid, ${version.id}::uuid,
                  ${JSON.stringify(values)}::jsonb)
        `);
        await tx.execute(sql`
          update tier2.form_assignment
          set status = 'completed', completed_at = now(), completed_by = ${signer.signedBy},
              channel = 'portal', updated_at = now()
          where id = ${target.id}
        `);
        if (target.is_consent && consentKind) {
          await recordConsent(tx, {
            patientId: target.patient_id,
            practiceId: target.practice_id,
            kind: consentKind,
            formTemplateVersionId: version.id,
            documentVersion: String(target.form_template_version),
            method: "portal",
            signer,
          });
        }
        return true;
      },
      undefined,
      { patientId: target.patient_id },
    );
    if (!written) return { ok: false, reason: "invalid" };
  } catch {
    // The one answer per assignment (0075's unique index), or a race with
    // the link or the tablet: already done.
    return { ok: false, reason: "duplicate" };
  }

  await afterSubmission(
    { practiceId: target.practice_id, patientId: target.patient_id, physicianId, schema: version.schema, context: { kind: "portal", refId: target.id } },
    values,
  );
  // The cabinet's bell (#180). Best-effort.
  await recordFormCompleted({
    practiceId: target.practice_id,
    physicianId: physicianId ?? null,
    patientId: target.patient_id,
    form: { templateId: target.form_template_ref },
  });

  // What the Programare still owes; none left closes its e-mail invitation,
  // exactly as when the last form is filled from the link.
  const remaining = await runWithAuditedSystemContext(
    target.practice_id,
    { action: "form_assignment.read", resourceTable: "tier2.form_assignment", patientId: target.patient_id },
    async (tx) => {
      const [left] = (await tx.execute(sql`
        select count(*)::int as n from tier2.form_assignment
        where appointment_ref = ${appointmentRef}::uuid and patient_id = ${target.patient_id}
          and status in ('pending', 'in_progress') and not in_office_only
      `)) as unknown as { n: number }[];
      if ((left?.n ?? 0) === 0) {
        await tx.execute(sql`
          update tier2.patient_invitation set status = 'completed', updated_at = now()
          where appointment_ref = ${appointmentRef}::uuid and status in ('sent', 'opened')
        `);
      }
      return left?.n ?? 0;
    },
  );
  return { ok: true, remaining };
}
