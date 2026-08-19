import "server-only";

import { sql } from "drizzle-orm";

import type { FormSchema } from "@/features/forms/schema";
import type { ExtractedField } from "@/lib/ai/extraction/extract";
import type { Tier2Tx } from "@/lib/db/session";
import type { ReviewFieldEntry } from "@/features/scribe/server/review";

// The row-model repository for note fields (W4, migration 0062).
//
// WHAT THIS IS FOR. The review surface currently persists the whole draft as
// one `note_drafts.fields` jsonb blob. Spec Phase C wants one row per field, so
// per-field confirmation, FR-014 edit-distance metrics and a later DES export
// become queries instead of jsonb walks.
//
// ⚠️ THE MIGRATION RULE (implementation-plan.md §3): this module exists and is
// tested BEFORE anything switches to it, and long before the jsonb columns are
// dropped. With an empty database, an incomplete migration will not announce
// itself — these functions and their tests are the only thing standing there.
//
// ⚠️ IT RETURNS THE SHAPE THE UI ALREADY CONSUMES (`ReviewFieldEntry`), on
// purpose. The switchover then swaps persistence calls rather than rewriting
// the review pane, which keeps the 11 capabilities catalogued in
// component-reuse-map.md §4.4 — status, confidence, evidence, aiValue,
// lineStatuses — intact by construction rather than by care.

// ---------------------------------------------------------------------------
// Value codec — the riskiest 40 lines in W4
// ---------------------------------------------------------------------------
// A field's value is heterogeneous: string, number, boolean, string[],
// MedicationLine[], Icd10Selection[], or null. The typed columns exist so
// simple values are queryable (a vitals trend, a numeric series); everything
// composite goes to value_json.
//
// ⚠️ THE ROUND TRIP MUST BE LOSSLESS. A codec that turns the number 0 into
// null, or `false` into "not answered", silently corrupts a clinical record in
// a way no error surfaces. decode(encode(v)) === v is asserted for every shape
// in tests/unit/note-field-codec.test.ts, including the falsy ones.

export type ColumnValues = {
  valueText: string | null;
  valueNum: number | null;
  valueDate: string | null;
  valueJson: unknown | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function encodeValue(
  value: ExtractedField["value"],
  fieldType: string,
): ColumnValues {
  const empty: ColumnValues = {
    valueText: null,
    valueNum: null,
    valueDate: null,
    valueJson: null,
  };

  // null is "not answered" and must survive as exactly that — distinct from
  // "" and from 0, both of which are real answers.
  if (value === null || value === undefined) return empty;

  if (typeof value === "string") {
    // A date field's value stays in value_date so it can be compared and
    // ordered; anything else that happens to look like a date does not.
    if (fieldType === "date" && ISO_DATE.test(value)) {
      return { ...empty, valueDate: value };
    }

    // ⚠️ NUMBERS ARE STRINGS IN THIS SYSTEM, DELIBERATELY. values.ts:13-15:
    // "kept as string so units/precision survive round-trips" — "36,6" with
    // the Romanian decimal comma, "120.0" with its trailing zero. Parsing
    // those into a numeric column and reading them back would silently
    // normalise what a physician typed.
    //
    // So value_text stays AUTHORITATIVE and value_num is DERIVED: populated
    // only so a vitals trend or a numeric series is a query rather than a
    // jsonb walk, which is the whole reason for normalising. decodeValue
    // never reads it. Nothing may treat value_num as the record.
    if (fieldType === "number") {
      const numeric = Number(value.replace(",", "."));
      return {
        ...empty,
        valueText: value,
        valueNum: Number.isFinite(numeric) && value.trim() !== "" ? numeric : null,
      };
    }

    return { ...empty, valueText: value };
  }

  // Booleans go to value_json rather than value_text, so `false` cannot be
  // confused with the empty string on the way back.
  if (typeof value === "boolean") return { ...empty, valueJson: value };

  // Arrays and objects — string[], MedicationLine[], Icd10Selection[].
  return { ...empty, valueJson: value };
}

export function decodeValue(cols: ColumnValues): ExtractedField["value"] {
  // value_text before value_num, always: for a number field both are set and
  // value_text is the authoritative one (see encodeValue). value_num is a
  // derived query aid and is never read back into the record.
  if (cols.valueText !== null) return cols.valueText;
  if (cols.valueDate !== null) return cols.valueDate;
  // `?? null` is deliberate: valueJson may legitimately BE `false`, which a
  // truthiness check would drop.
  return cols.valueJson === undefined ? null : (cols.valueJson as ExtractedField["value"]);
}

// ---------------------------------------------------------------------------
// Read / write
// ---------------------------------------------------------------------------

type Row = {
  field_key: string;
  field_type: string;
  safety_type: string | null;
  value_text: string | null;
  value_num: string | number | null;
  value_date: string | null;
  value_json: unknown;
  status: ReviewFieldEntry["status"];
  ai_value: unknown;
  confidence: string | number | null;
  evidence: string | null;
  line_statuses: unknown;
};

function toEntry(r: Row): ReviewFieldEntry {
  const entry: ReviewFieldEntry = {
    value: decodeValue({
      valueText: r.value_text,
      valueNum: r.value_num === null ? null : Number(r.value_num),
      valueDate: r.value_date,
      valueJson: r.value_json,
    }),
    status: r.status,
    confidence: r.confidence === null ? 0 : Number(r.confidence),
    evidence: r.evidence ?? "",
  } as ReviewFieldEntry;

  // `undefined`, not null: aiValue is "never edited" when absent, and the
  // FR-014 metric distinguishes that from "edited to null".
  if (r.ai_value !== null && r.ai_value !== undefined) {
    entry.aiValue = r.ai_value as ReviewFieldEntry["value"];
  }
  if (Array.isArray(r.line_statuses)) {
    entry.lineStatuses = r.line_statuses as ReviewFieldEntry["lineStatuses"];
  }
  return entry;
}

/** The whole draft, keyed by field key — the shape the review pane consumes. */
export async function readNoteFields(
  tx: Tier2Tx,
  visitId: string,
): Promise<Record<string, ReviewFieldEntry>> {
  const rows = (await tx.execute(sql`
    SELECT field_key, field_type, safety_type, value_text, value_num, value_date,
           value_json, status, ai_value, confidence, evidence, line_statuses
    FROM tier2.visit_note_field
    WHERE visit_id = ${visitId}
  `)) as unknown as Row[];

  const out: Record<string, ReviewFieldEntry> = {};
  for (const r of rows) out[r.field_key] = toEntry(r);
  return out;
}

/** One field, for the per-field review actions. Null when it does not exist. */
export async function readNoteField(
  tx: Tier2Tx,
  visitId: string,
  fieldKey: string,
): Promise<ReviewFieldEntry | null> {
  const rows = (await tx.execute(sql`
    SELECT field_key, field_type, safety_type, value_text, value_num, value_date,
           value_json, status, ai_value, confidence, evidence, line_statuses
    FROM tier2.visit_note_field
    WHERE visit_id = ${visitId} AND field_key = ${fieldKey}
  `)) as unknown as Row[];
  return rows.length === 0 ? null : toEntry(rows[0]);
}

/**
 * Persist one reviewed field.
 *
 * ⚠️ NOT a locking read — the caller already holds the tier2.note_drafts row
 * lock, which is what serializes per-field actions against each other and
 * against confirmNote (review.ts:96-108, confirm.ts:190-210). Moving the field
 * DATA to rows deliberately did not move the LOCK: keeping one anchor row means
 * the concurrency model documented in those comments still holds, rather than
 * being silently traded for per-field locks nobody reasoned about.
 */
export async function writeNoteField(
  tx: Tier2Tx,
  params: {
    visitId: string;
    fieldKey: string;
    fieldType: string;
    entry: ReviewFieldEntry;
    confirmedBy?: string | null;
  },
): Promise<void> {
  const cols = encodeValue(params.entry.value, params.fieldType);
  const confirming = params.entry.status === "confirmed";
  await tx.execute(sql`
    UPDATE tier2.visit_note_field SET
      value_text    = ${cols.valueText},
      value_num     = ${cols.valueNum},
      value_date    = ${cols.valueDate},
      value_json    = ${cols.valueJson === null ? null : JSON.stringify(cols.valueJson)}::jsonb,
      status        = ${params.entry.status},
      ai_value      = ${
        params.entry.aiValue === undefined
          ? null
          : JSON.stringify(params.entry.aiValue)
      }::jsonb,
      line_statuses = ${
        params.entry.lineStatuses === undefined
          ? null
          : JSON.stringify(params.entry.lineStatuses)
      }::jsonb,
      confirmed_by  = ${confirming ? (params.confirmedBy ?? null) : null},
      confirmed_at  = ${confirming ? sql`NOW()` : sql`NULL`},
      updated_at    = NOW()
    WHERE visit_id = ${params.visitId} AND field_key = ${params.fieldKey}
  `);
}

/**
 * Seed the field rows for a visit from an extraction result.
 *
 * Idempotent per (visit_id, field_key) so a pipeline replay upserts rather
 * than duplicating — the same property `note_drafts`'s unique-on-visit index
 * gives today. A replay must NOT reset review state a physician has already
 * entered, so the conflict clause deliberately leaves status/confirmed alone.
 */
export async function writeNoteFields(
  tx: Tier2Tx,
  params: {
    visitId: string;
    practiceId: string;
    physicianId: string;
    schema: FormSchema;
    // `ReviewFieldEntry` rather than `ExtractedField`: extraction never emits
    // aiValue or lineStatuses, but a writer that DROPS fields it was handed is
    // exactly the lossy behaviour this migration is dangerous for. Accepting
    // the wider shape means the same function faithfully seeds a mid-review
    // draft (fixtures, a future re-import) as well as a fresh extraction.
    fields: Record<string, ExtractedField | ReviewFieldEntry>;
  },
): Promise<number> {
  let written = 0;
  for (const field of params.schema.fields) {
    if (field.type === "section") continue; // layout only, carries no value
    const extracted = params.fields[field.key] as ReviewFieldEntry | undefined;
    if (!extracted) continue;

    const cols = encodeValue(extracted.value, field.type);
    await tx.execute(sql`
      INSERT INTO tier2.visit_note_field
        (visit_id, practice_id, physician_id, field_key, field_type, safety_type,
         value_text, value_num, value_date, value_json,
         status, ai_suggested, confidence, evidence, ai_value, line_statuses)
      VALUES (
        ${params.visitId}, ${params.practiceId}, ${params.physicianId},
        ${field.key}, ${field.type}, ${field.safetyType ?? null},
        ${cols.valueText}, ${cols.valueNum}, ${cols.valueDate},
        ${cols.valueJson === null ? null : JSON.stringify(cols.valueJson)}::jsonb,
        ${extracted.status ?? "pending"}, true,
        ${extracted.confidence ?? null}, ${extracted.evidence ?? null},
        ${extracted.aiValue === undefined ? null : JSON.stringify(extracted.aiValue)}::jsonb,
        ${
          extracted.lineStatuses === undefined
            ? null
            : JSON.stringify(extracted.lineStatuses)
        }::jsonb
      )
      ON CONFLICT (visit_id, field_key) DO UPDATE SET
        value_text = EXCLUDED.value_text,
        value_num  = EXCLUDED.value_num,
        value_date = EXCLUDED.value_date,
        value_json = EXCLUDED.value_json,
        confidence = EXCLUDED.confidence,
        evidence   = EXCLUDED.evidence,
        updated_at = NOW()
      -- ⚠️ status, ai_value, line_statuses, confirmed_* are NOT overwritten: a
      -- pipeline replay must never undo a physician's review.
      WHERE tier2.visit_note_field.status = 'pending'
    `);
    written += 1;
  }
  return written;
}

/**
 * Replace a visit's diagnoses. ICD-10 codes are re-validated by the CALLER
 * against tier1.icd10_codes before this runs — this module never accepts a
 * code it has not been told is real, matching review.ts:545-556.
 */
export async function writeDiagnoses(
  tx: Tier2Tx,
  params: {
    visitId: string;
    practiceId: string;
    selections: { code: string; label: string; rank?: "principal" | "secondary" }[];
  },
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM tier2.visit_diagnosis WHERE visit_id = ${params.visitId}
  `);
  for (const [i, s] of params.selections.entries()) {
    // The first selection is the principal unless one is named explicitly —
    // and the partial unique index makes a second principal impossible.
    const rank = s.rank ?? (i === 0 ? "principal" : "secondary");
    await tx.execute(sql`
      INSERT INTO tier2.visit_diagnosis
        (visit_id, practice_id, icd10_code, icd10_label, rank)
      VALUES (${params.visitId}, ${params.practiceId}, ${s.code}, ${s.label}, ${rank})
      ON CONFLICT (visit_id, icd10_code) DO UPDATE SET
        icd10_label = EXCLUDED.icd10_label,
        rank        = EXCLUDED.rank
    `);
  }
}

export async function readDiagnoses(
  tx: Tier2Tx,
  visitId: string,
): Promise<{ code: string; label: string; rank: string }[]> {
  const rows = (await tx.execute(sql`
    SELECT icd10_code, icd10_label, rank FROM tier2.visit_diagnosis
    WHERE visit_id = ${visitId}
    ORDER BY CASE rank WHEN 'principal' THEN 0 ELSE 1 END, icd10_code
  `)) as unknown as { icd10_code: string; icd10_label: string; rank: string }[];
  return rows.map((r) => ({ code: r.icd10_code, label: r.icd10_label, rank: r.rank }));
}
