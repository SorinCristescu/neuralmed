"use server";

// Controlled-terminology search (W1/W2). The read side of migration 0059.
//
// This is the ONLY source a `safetyType: "allergy"` field accepts — the same
// contract icd10.ts holds for diagnosis codes: the component proposes, a human
// picks a row from here, and the server re-validates the code before anything
// is persisted. Free text reaches the record only through the marked
// "other, specify" hatch (§4.4), which is logged, never auto-mapped.
//
// TWO LABELS, ONE CODE (§4.2). The caller states which surface it is rendering
// for and gets the right label: `label_patient` in the portal, `label_clinical`
// in the cabinet. The stored value is the code either way — which is what makes
// a patient declaration and a physician record the same data.

import { sql } from "drizzle-orm";
import { z } from "zod";

import { db1 } from "@/lib/db/tier1/client";

const searchSchema = z.object({
  terminology: z.enum([
    "allergen",
    "allergy_reaction",
    "condition",
    "family_condition",
    "risk_factor",
    "immunisation",
    "procedure",
  ]),
  q: z.string().trim().max(80).optional(),
  /** Which label to return. Patient surfaces never see the clinical wording. */
  audience: z.enum(["patient", "clinical"]).default("patient"),
  practiceId: z.uuid().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export type TerminologyHit = {
  code: string;
  label: string;
  /** The other label, for the "știați că" hint and for physician review. */
  labelAlt: string;
  category: string | null;
  /** True when the row came from the practice's own extension list (§5.4). */
  practiceLocal: boolean;
};

export async function searchTerminology(
  params: z.infer<typeof searchSchema>,
): Promise<
  { ok: true; hits: TerminologyHit[] } | { ok: false; error: { code: string; message: string } }
> {
  const parsed = searchSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION", message: "Parametri de căutare invalizi." },
    };
  }
  const { terminology, q, audience, practiceId, limit } = parsed.data;
  const patientFacing = audience === "patient";
  const needle = `%${(q ?? "").trim()}%`;
  const max = limit ?? 30;

  // Platform entries plus this practice's own extensions, in one ranked list.
  // ⚠️ tier1 has no FORCE RLS — the practice_id predicate below is the ONLY
  // thing scoping the extension rows, so it is not optional.
  const rows = (await db1.execute(sql`
    SELECT code, label, label_alt, category, practice_local FROM (
      SELECT
        code,
        ${patientFacing ? sql`label_patient` : sql`label_clinical`} AS label,
        ${patientFacing ? sql`label_clinical` : sql`label_patient`} AS label_alt,
        category,
        false AS practice_local,
        public.f_unaccent(
          label_patient || ' ' || label_clinical || ' ' ||
          COALESCE(public.f_text_array_join(synonyms, ' '), '')
        ) AS haystack
      FROM tier1.terminology_item
      WHERE active
        AND terminology_code = ${terminology}
        AND (${!patientFacing} OR patient_selectable)
        AND (${patientFacing} OR physician_selectable)

      UNION ALL

      SELECT
        code,
        ${patientFacing ? sql`label_patient` : sql`label_clinical`} AS label,
        ${patientFacing ? sql`label_clinical` : sql`label_patient`} AS label_alt,
        NULL AS category,
        true AS practice_local,
        public.f_unaccent(
          label_patient || ' ' || label_clinical || ' ' ||
          COALESCE(public.f_text_array_join(synonyms, ' '), '')
        ) AS haystack
      FROM tier1.practice_terminology_item
      WHERE active
        AND terminology_code = ${terminology}
        AND practice_id = ${practiceId ?? null}
    ) t
    WHERE ${(q ?? "").trim().length === 0} OR t.haystack ILIKE public.f_unaccent(${needle})
    ORDER BY t.practice_local DESC, t.label
    LIMIT ${max}
  `)) as unknown as {
    code: string;
    label: string;
    label_alt: string;
    category: string | null;
    practice_local: boolean;
  }[];

  return {
    ok: true as const,
    hits: rows.map((r) => ({
      code: r.code,
      label: r.label,
      labelAlt: r.label_alt,
      category: r.category,
      practiceLocal: r.practice_local,
    })),
  };
}

/**
 * Re-validate codes server-side before persistence. The component picks; this
 * is what makes the pick binding. Returns the subset that does NOT resolve —
 * an empty array means every code is real.
 *
 * Mirrors the ICD-10 contract in scribe/server/review.ts:545-556: the client
 * is never trusted to have sent a code that exists.
 */
export async function validateTerminologyCodes(params: {
  terminology: string;
  codes: string[];
  practiceId?: string;
}): Promise<string[]> {
  const codes = [...new Set(params.codes.filter((c) => typeof c === "string" && c.length > 0))];
  if (codes.length === 0) return [];
  const rows = (await db1.execute(sql`
    SELECT code FROM tier1.terminology_item
    WHERE active AND terminology_code = ${params.terminology}
      AND code IN (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})
    UNION
    SELECT code FROM tier1.practice_terminology_item
    WHERE active AND terminology_code = ${params.terminology}
      AND practice_id = ${params.practiceId ?? null}
      AND code IN (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})
  `)) as unknown as { code: string }[];
  const found = new Set(rows.map((r) => r.code));
  return codes.filter((c) => !found.has(c));
}

/**
 * The patient-facing label for a code, for storing alongside it.
 *
 * ⚠️ RESOLVED SERVER-SIDE, DELIBERATELY. The picker's onChange returns CODES,
 * not labels, so a client that stored what it had would write "atc_J01C" into
 * tier2.patient_allergy.allergen_text — and that column is what a prescribing
 * banner renders in the three seconds a physician has to read it. Looking the
 * label up here also means a client cannot mislabel a code it does not like.
 *
 * Returns null for an unknown code, so the caller can refuse rather than store
 * an allergen the terminology does not contain.
 */
export async function labelForCode(params: {
  terminology: string;
  code: string;
  practiceId?: string;
}): Promise<string | null> {
  const rows = (await db1.execute(sql`
    SELECT label_patient, label_clinical FROM tier1.terminology_item
    WHERE active AND terminology_code = ${params.terminology}
      AND code = ${params.code}
    UNION ALL
    SELECT label_patient, label_clinical FROM tier1.practice_terminology_item
    WHERE active AND terminology_code = ${params.terminology}
      AND practice_id = ${params.practiceId ?? null}
      AND code = ${params.code}
    LIMIT 1
  `)) as unknown as { label_patient: string; label_clinical: string }[];
  const row = rows[0];
  if (!row) return null;
  // The PATIENT-facing label (§4: two labels per entry, both NOT NULL) —
  // this is the wording the person declaring it actually chose from.
  return row.label_patient;
}
