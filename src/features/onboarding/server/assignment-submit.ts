import "server-only";

import { eq, sql } from "drizzle-orm";

import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { persistSubmission } from "@/features/forms/server/submit";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplateVersions } from "@/lib/db/tier1/schema";

// Answering ONE assigned form, from whichever surface the patient is on.
//
// The link and the kiosk both have to: find the assignment, resolve the schema
// version PINNED to it, find the treating physician, and write the answers
// through the shared submit tail. Written twice, the second copy is where the
// pinning or the red-flag escalation quietly goes missing — so it is written
// once and the surfaces differ only in what they do afterwards (the link
// reports what is left; the kiosk closes the session).

export type ResolvedAssignment = {
  assignmentId: string;
  patientId: string;
  appointmentRef: string;
  formTemplateRef: string;
  version: number;
  versionId: string;
  isConsent: boolean;
  inOfficeOnly: boolean;
  schema: FormSchema;
};

export type AssignmentSubmitResult =
  | { ok: true; assignment: ResolvedAssignment }
  | {
      ok: false;
      reason: "invalid" | "validation" | "duplicate" | "in_office_only" | "completed";
    };

/** Load an assignment with its pinned schema, scoped to one practice. */
export async function loadAssignment(
  practiceId: string,
  assignmentId: string,
  patientId?: string,
): Promise<ResolvedAssignment | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    {
      action: "form_assignment.read",
      resourceTable: "tier2.form_assignment",
      resourceId: assignmentId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, patient_id, appointment_ref, form_template_ref,
               form_template_version, is_consent, in_office_only, status
        from tier2.form_assignment
        where id = ${assignmentId}
          and practice_id = ${practiceId}
          ${patientId ? sql`and patient_id = ${patientId}` : sql``}
        limit 1
      `)) as unknown as {
        id: string;
        patient_id: string;
        appointment_ref: string | null;
        form_template_ref: string;
        form_template_version: number;
        is_consent: boolean;
        in_office_only: boolean;
        status: string;
      }[],
  );

  const row = rows[0];
  // intake_responses.appointment_ref is NOT NULL while an assignment's is
  // nullable. Refuse rather than relax the column: an answer that belongs to no
  // encounter has nowhere in the record to hang.
  if (!row || !row.appointment_ref) return null;

  const [version] = await db1
    .select({ id: formTemplateVersions.id, schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .where(
      sql`${formTemplateVersions.templateId} = ${row.form_template_ref}
          and ${formTemplateVersions.version} = ${row.form_template_version}`,
    )
    .limit(1);
  if (!version) return null;

  const parsed = parseFormSchema(version.schema);
  if (!parsed.success) return null;

  return {
    assignmentId: row.id,
    patientId: row.patient_id,
    appointmentRef: row.appointment_ref,
    formTemplateRef: row.form_template_ref,
    version: row.form_template_version,
    versionId: version.id,
    isConsent: row.is_consent,
    inOfficeOnly: row.in_office_only,
    schema: parsed.data,
  };
}

/**
 * Validate and store the answers to one assignment.
 *
 * Does NOT flip the assignment's status — the caller does that, in the same
 * transaction as whatever else its surface owes (a consent row, a session
 * close). Splitting the two is what lets each surface keep its own atomicity.
 */
export async function persistAssignmentAnswers(
  practiceId: string,
  input: { assignment: ResolvedAssignment; values: unknown; context: "link" | "kiosk" },
): Promise<{ ok: true } | { ok: false; reason: "validation" | "duplicate" }> {
  const { assignment } = input;

  const [appt] = await db1
    .select({ physicianId: appointments.physicianId })
    .from(appointments)
    .where(eq(appointments.id, assignment.appointmentRef))
    .limit(1);

  const persisted = await persistSubmission({
    practiceId,
    patientId: assignment.patientId,
    physicianId: appt?.physicianId ?? null,
    appointmentRef: assignment.appointmentRef,
    assignmentRef: assignment.assignmentId,
    templateVersionId: assignment.versionId,
    schema: assignment.schema,
    values: input.values,
    context: { kind: input.context, refId: assignment.assignmentId },
  });
  return persisted.ok ? { ok: true } : { ok: false, reason: persisted.reason };
}
