import "server-only";

import { sql } from "drizzle-orm";

import { escalateRedFlags } from "@/features/forms/server/escalate";
import { buildFormValuesSchema, stripHiddenValues } from "@/features/forms/values";
import type { FormSchema } from "@/features/forms/schema";
import { projectIntakeDeclarations } from "@/features/intake/server/declarations";
import { projectRecordTargets } from "@/features/intake/server/record-projection";
import { runWithAuditedSystemContext } from "@/lib/db/session";

// One place a patient-filled form becomes a record.
//
// Extracted from intake/server/tokens.ts, which owned this tail alone while
// three surfaces needed it: the legacy intake token, the invitation link
// (0075) and the kiosk. The tail is not the write — it is what happens AFTER
// the write:
//
//   · projectIntakeDeclarations folds safety-typed answers into the cumulative
//     record, which is how a declared allergy becomes reachable by the
//     prescribing surface instead of sitting in a jsonb key nothing reads
//     (audit finding X-2);
//   · escalateRedFlags turns a marked answer into a physician task.
//
// A second surface that wrote answers without this tail would look correct in
// every test and quietly drop both. That is the whole reason this module
// exists rather than each caller inserting its own row.

export type SubmissionOutcome =
  | { ok: true }
  | { ok: false; reason: "validation" | "duplicate" };

type SubmissionContext = { kind: "intake" | "link" | "kiosk" | "portal"; refId: string };

/**
 * The answers as they are stored: valid against the pinned schema, with the
 * fields the patient could not see removed. null: not valid.
 */
export function submittedValues(schema: FormSchema, raw: unknown): Record<string, unknown> | null {
  const parsed = buildFormValuesSchema(schema).safeParse(raw);
  return parsed.success ? stripHiddenValues(schema, parsed.data as Record<string, unknown>) : null;
}

export async function persistSubmission(input: {
  practiceId: string;
  patientId: string;
  /** The treating physician, so a red-flag task is scoped to them. */
  physicianId?: string | null;
  appointmentRef: string;
  /** Set for assignment-backed submissions (link, kiosk); null for the legacy token. */
  assignmentRef?: string | null;
  templateVersionId: string;
  schema: FormSchema;
  values: unknown;
  context: SubmissionContext;
}): Promise<SubmissionOutcome> {
  // Answers to fields the patient could not see are not stored or projected.
  const values = submittedValues(input.schema, input.values);
  if (!values) return { ok: false, reason: "validation" };

  // The PHI write, through the audited system context (member-less; the
  // practice comes from the token/session, never from the request). The
  // partial unique indexes from 0075 are the final guard against a double
  // submission — one row per assignment, or one per appointment for legacy.
  try {
    await runWithAuditedSystemContext(
      input.practiceId,
      {
        action: "intake_response.write",
        resourceTable: "tier2.intake_responses",
        resourceId: input.assignmentRef ?? input.appointmentRef,
      },
      (tx) =>
        tx.execute(sql`
          INSERT INTO tier2.intake_responses
            (practice_id, appointment_ref, assignment_ref, template_version_id, responses)
          VALUES (
            ${input.practiceId}::uuid,
            ${input.appointmentRef}::uuid,
            ${input.assignmentRef ?? null}::uuid,
            ${input.templateVersionId}::uuid,
            ${JSON.stringify(values)}::jsonb
          )
        `),
    );
  } catch {
    return { ok: false, reason: "duplicate" };
  }

  await afterSubmission(input, values);
  return { ok: true };
}

/**
 * What follows a stored answer (the tail this module exists for): the
 * declarations and record targets projected, the red flags escalated. The
 * portal (#88) stores the answer in the account's own RLS context, then calls
 * this, exactly like the surfaces above.
 */
export async function afterSubmission(
  input: {
    practiceId: string;
    patientId: string;
    physicianId?: string | null;
    schema: FormSchema;
    context: SubmissionContext;
  },
  values: Record<string, unknown>,
): Promise<void> {
  // ⚠️ BOTH of the following are deliberately best-effort and AFTER the write.
  // The patient has already submitted successfully; a projection or escalation
  // failure must never turn into "please fill the form again". The response row
  // is the source of truth and both are derivable from it.
  try {
    await projectIntakeDeclarations({
      practiceId: input.practiceId,
      patientId: input.patientId,
      schema: input.schema,
      values,
    });
  } catch (err) {
    console.error(
      `[forms] declaration projection failed for ${input.context.kind} ${input.context.refId}:`,
      err instanceof Error ? err.message : err,
    );
  }
  // Separately best-effort: an allergy that landed must not be lost because a
  // history row did not, and vice versa.
  try {
    await projectRecordTargets({
      practiceId: input.practiceId,
      patientId: input.patientId,
      schema: input.schema,
      values,
    });
  } catch (err) {
    console.error(
      `[forms] record projection failed for ${input.context.kind} ${input.context.refId}:`,
      err instanceof Error ? err.message : err,
    );
  }

  try {
    await escalateRedFlags({
      practiceId: input.practiceId,
      patientId: input.patientId,
      physicianId: input.physicianId ?? undefined,
      schema: input.schema,
      values,
      context: input.context,
    });
  } catch (err) {
    console.error(
      `[forms] red-flag escalation failed for ${input.context.kind} ${input.context.refId}:`,
      err instanceof Error ? err.message : err,
    );
  }
}
