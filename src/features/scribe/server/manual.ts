import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import type { FormSchema } from "@/features/forms/schema";
import { buildFormValuesSchema } from "@/features/forms/values";
import { loadSchema, failure } from "@/features/scribe/server/review";
import type { CaptureFailure } from "@/features/scribe/server/capture";

// Manual note fallback (TASK-044, PRD § API — scribe.manualNote, FR-015). The
// escape hatch when the AI path can't run (mic failure, unusable audio,
// offline capture): the physician fills the SAME practice schema by hand
// (rendered by the shared FormRenderer) and it becomes an immutable
// tier2.notes row — no AI, no draft, no per-line safety UI (manual entry is
// plain fields; the AI-review safety gates don't apply here).
//
// Values are validated with the schema's OWN values validator
// (buildFormValuesSchema) — the same one the renderer resolves against — so
// the server never trusts the client to have enforced required/typed fields.

// Drop the renderer's empty sentinels ("" / []) so the note carries only
// filled fields (a manual note legitimately leaves optional fields blank).
function nonEmptyFields(
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === "" || value === null || value === undefined) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

export type ManualForm = {
  schema: FormSchema;
  // A note already exists (AI-confirmed or manually saved) → show it read-only
  // instead of the blank form; the manual path never overwrites a note.
  note: { fields: Record<string, unknown> } | null;
};

// Loads the schema for the manual editor and any note already on the visit
// (the manual path is reachable from ANY visit state, FR-015).
export async function getManualFormForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<{ ok: true; data: ManualForm } | { ok: false; error: CaptureFailure }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits", resourceId: params.visitId },
    async (tx) =>
      (await tx.execute(sql`
        select v.note_template_version_id, n.fields as note_fields
        from tier2.visits v
        left join tier2.notes n on n.visit_id = v.id
        where v.id = ${params.visitId} and v.physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        note_template_version_id: string;
        note_fields: Record<string, unknown> | null;
      }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }
  const schema = await loadSchema(rows[0].note_template_version_id);
  if (!schema) {
    return failure("VALIDATION", "Schema formularului nu a putut fi încărcată.");
  }
  return {
    ok: true,
    data: {
      schema,
      note: rows[0].note_fields ? { fields: rows[0].note_fields } : null,
    },
  };
}

export async function manualNoteForContext(
  ctx: PracticeContext,
  params: { visitId: string; fields: Record<string, unknown> },
): Promise<{ ok: true; noteId: string } | { ok: false; error: CaptureFailure }> {
  // Audited read: the visit must be OURS; load its schema for validation.
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits", resourceId: params.visitId },
    async (tx) =>
      (await tx.execute(sql`
        select patient_id, note_template_version_id, status
        from tier2.visits
        where id = ${params.visitId} and physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        patient_id: string;
        note_template_version_id: string;
        status: string;
      }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }
  const { patient_id: patientId, note_template_version_id: templateVersionId } =
    rows[0];

  const schema = await loadSchema(templateVersionId);
  if (!schema) {
    return failure("VALIDATION", "Schema formularului nu a putut fi încărcată.");
  }

  // Validate what the physician typed against the schema's values contract.
  const parsed = buildFormValuesSchema(schema).safeParse(params.fields);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.join(".") ?? "";
    return failure(
      "VALIDATION",
      where ? `Câmpul „${where}”: ${first.message}` : "Date invalide în formular.",
    );
  }
  const noteFields = nonEmptyFields(parsed.data);

  const written = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note.confirm",
      resourceTable: "tier2.notes",
      resourceId: params.visitId,
      patientId,
    },
    async (tx) => {
      const vrows = (await tx.execute(sql`
        select status from tier2.visits
        where id = ${params.visitId} and physician_id = ${ctx.memberId}
        for update
      `)) as unknown as { status: string }[];
      // An aborted capture was discarded on purpose — documenting it would
      // resurrect a visit the physician threw away. Start a new one instead.
      if (vrows.length === 0 || vrows[0].status === "aborted") {
        return { gone: true as const };
      }

      // A draft in review is the AI path succeeding — a manual note here would
      // orphan the reviewed draft. Reject; the physician reviews (or rejects)
      // the draft instead.
      if (vrows[0].status === "draft_ready") {
        return { draftInReview: true as const };
      }
      // A visit gets exactly one note; if a note already landed (AI-confirmed
      // or manual), this is a correction (amendment), not a manual note.
      const existing = (await tx.execute(sql`
        select id from tier2.notes where visit_id = ${params.visitId}
      `)) as unknown as { id: string }[];
      if (existing.length > 0) return { conflict: true as const };

      const noteRows = (await tx.execute(sql`
        insert into tier2.notes
          (visit_id, practice_id, physician_id, patient_id,
           template_version_id, fields, icd10_codes, confirmed_by)
        values
          (${params.visitId}, ${ctx.practiceId}, ${ctx.memberId}, ${patientId},
           ${templateVersionId}, ${JSON.stringify(noteFields)}::jsonb,
           '{}'::text[], ${ctx.memberId})
        returning id
      `)) as unknown as { id: string }[];

      await tx.execute(sql`
        update tier2.visits
        set status = 'manual', processing_error = null
        where id = ${params.visitId}
      `);

      return { noteId: noteRows[0].id };
    },
  );

  if ("gone" in written) return failure("GONE", "Vizita nu mai există.");
  if ("draftInReview" in written) {
    return failure(
      "CONFLICT",
      "Vizita are o schiță AI de revizuit — folosiți revizuirea, nu nota manuală.",
    );
  }
  if ("conflict" in written) {
    return failure("CONFLICT", "Vizita are deja o notă — folosiți o corecție.");
  }
  return { ok: true, noteId: written.noteId };
}
