import "server-only";

import { detectRedFlags, type RedFlagHit } from "@/features/forms/red-flags";
import type { FormSchema } from "@/features/forms/schema";
import { createSystemTask } from "@/features/tasks/server/tasks";

// `red_flag` escalation — the SERVER half (W7, spec §3.5 :433, audit I-8).
//
// The pure detection rule lives in features/forms/red-flags.ts. This module
// does one thing: turn its hits into the escalation the builder has been
// promising since the beginning.
//
// ⚠️ IT ROUTES THROUGH createSystemTask AND NOTHING ELSE. That function
// already carries every property this escalation needs, and re-implementing
// any of them here would be a second copy to keep in step:
//   · the audited write (task.write) — so the escalation is in the audit log;
//   · physician_id set → the 0017 role policy makes the task visible to the
//     TREATING physician alone, never a colleague;
//   · pushHighPriorityTask — content-minimal Web Push, preference-gated,
//     best-effort;
//   · the in-app task itself, which is NOT preference-gated (types.ts adds
//     red_flag_response to NON_DISABLEABLE_IN_APP).
//
// ⚠️ THE ANSWER TEXT IS PHI AND STAYS IN tier2. It goes into tasks.detail,
// which 0017 documents as "tier2, never leaves". The push carries the SOURCE
// only — the physician learns that something was flagged, and reads what, in
// the app.

export type EscalationResult = {
  hits: RedFlagHit[];
  taskCreated: boolean;
};

/**
 * Escalate every marked red-flag answer in a submitted form.
 *
 * ONE task per submission, not one per field: three flagged answers on the
 * same intake are one clinical situation, and three notifications for it would
 * train the physician to dismiss them. The detail carries all the hits.
 *
 * ⚠️ CALLERS MUST NOT LET THIS BLOCK THE SUBMISSION. A patient who answered
 * honestly has done their part; an escalation failure is the practice's
 * problem, not a reason to tell them to fill the form again. Every call site
 * wraps this in the same try/catch the declaration projection uses, and logs.
 * The response row is the source of truth and the escalation is derivable
 * from it, so a failure here is recoverable — a lost submission is not.
 */
export async function escalateRedFlags(input: {
  practiceId: string;
  patientId: string;
  /** The treating physician. Without it the task is practice-wide, which is
   *  weaker scoping — pass it whenever the caller knows it. */
  physicianId?: string;
  schema: FormSchema;
  values: Record<string, unknown>;
  /** Where the answer came from, for the physician reading the task. */
  context: { kind: "intake" | "followup" | "portal" | "link" | "kiosk"; refId: string };
}): Promise<EscalationResult> {
  const hits = detectRedFlags(input.schema, input.values);
  if (hits.length === 0) return { hits, taskCreated: false };

  await createSystemTask({
    practiceId: input.practiceId,
    assigneeRole: "physician",
    physicianId: input.physicianId,
    patientId: input.patientId,
    source: "red_flag_response",
    detail: {
      contextKind: input.context.kind,
      refId: input.context.refId,
      formTitle: input.schema.title,
      // tier2 only — see the header.
      hits: hits.map((h) => ({ field: h.fieldKey, label: h.label, answer: h.answer })),
    },
  });

  return { hits, taskCreated: true };
}
