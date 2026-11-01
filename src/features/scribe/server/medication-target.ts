import "server-only";

import { sql } from "drizzle-orm";

import { loadSchema } from "@/features/scribe/server/review";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// /medications?visit=<id> (7.13, #179): the visit a nomenclator pick goes to.
//
//   review   the draft is under review → the pick becomes a line of the
//            visit's medication field, like „+ Adaugă medicament”
//   capture  the visit is being recorded → the pick is saved on the visit
//            and merged with the extraction afterwards
//
// Any other state (processing, confirmed, manual, someone else's visit)
// offers no „Adaugă la pacient”: the page is the plain nomenclator.

export type MedicationTargetMode = "review" | "capture";

export type MedicationTarget = {
  visitId: string;
  patientId: string;
  patientName: string;
  mode: MedicationTargetMode;
  /** The medication field of the visit's note template (review mode). */
  fieldKey: string | null;
};

/** Which mode a visit state allows; null when picks are closed. Pure. */
export function medicationTargetMode(status: string, hasRecording: boolean): MedicationTargetMode | null {
  if (status === "draft_ready") return "review";
  if (status === "in_progress" && hasRecording) return "capture";
  return null;
}

export async function getMedicationTargetForContext(
  ctx: PracticeContext,
  visitId: string,
): Promise<MedicationTarget | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits", resourceId: visitId },
    async (tx) =>
      (await tx.execute(sql`
        select v.id, v.patient_id, p.full_name, v.status, v.note_template_version_id,
               exists (select 1 from tier2.recordings r where r.visit_id = v.id) as has_recording
        from tier2.visits v
        join tier2.patients p on p.id = v.patient_id
        where v.id = ${visitId} and v.physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        id: string;
        patient_id: string;
        full_name: string;
        status: string;
        note_template_version_id: string;
        has_recording: boolean;
      }[],
  );
  const v = rows[0];
  if (!v) return null;
  const mode = medicationTargetMode(v.status, v.has_recording);
  if (!mode) return null;

  const schema = await loadSchema(v.note_template_version_id);
  const fieldKey = schema?.fields.find((f) => f.safetyType === "medication")?.key ?? null;
  // A template with no medication field has nowhere to put a review pick.
  if (mode === "review" && !fieldKey) return null;
  return { visitId: v.id, patientId: v.patient_id, patientName: v.full_name, mode, fieldKey };
}
