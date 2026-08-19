import "server-only";

import { sql } from "drizzle-orm";

import { FREE_TEXT_PREFIX } from "@/features/forms/safety-types";
import type { FormSchema } from "@/features/forms/schema";
import { db1 } from "@/lib/db/tier1/client";
import { runWithAuditedSystemContext } from "@/lib/db/session";

// Projects a submitted intake into the cumulative record (W3).
//
// WHY A PROJECTION AND NOT THE SOURCE OF TRUTH. tier2.intake_responses stays
// append-only and authoritative — it is what the patient actually submitted,
// and it must remain reproducible. These rows are a DERIVED, queryable view of
// the safety-typed answers, which is what makes a declared allergy reachable
// by the prescribing surface at all. Before this existed, the audit found
// allergy answers sitting in an arbitrary jsonb key, read by nothing (X-2).
//
// ⚠️ BEST-EFFORT BY DESIGN. The intake response is already committed when this
// runs. A failure here must never fail the patient's submission — they would
// be told to fill the form again while their answers sit safely in the
// database. Callers log and continue.
//
// ⚠️ EVERY ROW LANDS UNCONFIRMED. `recordAllergy` is not reused here precisely
// because that function takes a practice context with a member; this path is
// member-less (the patient acted, not a clinician), so nothing can accidentally
// stamp confirmation. Source is always 'patient_declared'.

/** Safety-typed field values, keyed by field key. */
function catalogueAnswers(
  schema: FormSchema,
  values: Record<string, unknown>,
  safetyType: string,
): string[] {
  const out: string[] = [];
  for (const field of schema.fields) {
    if (field.safetyType !== safetyType) continue;
    const v = values[field.key];
    if (Array.isArray(v)) out.push(...v.filter((x): x is string => typeof x === "string"));
  }
  return out;
}

type ResolvedAllergen = {
  code: string | null;
  text: string;
  atcCode: string | null;
  cimCode: string | null;
  allergenType: string;
};

/** Resolve codes to their clinical label + bindings; keep free text as-is. */
async function resolveAllergens(entries: string[]): Promise<ResolvedAllergen[]> {
  const codes = entries.filter((e) => !e.startsWith(FREE_TEXT_PREFIX));
  const free = entries
    .filter((e) => e.startsWith(FREE_TEXT_PREFIX))
    .map((e) => e.slice(FREE_TEXT_PREFIX.length).trim())
    .filter(Boolean);

  const resolved: ResolvedAllergen[] = [];

  if (codes.length > 0) {
    const rows = (await db1.execute(sql`
      SELECT code, label_clinical, atc_code, cim_code, category
      FROM tier1.terminology_item
      WHERE terminology_code = 'allergen' AND active
        AND code IN (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})
    `)) as unknown as {
      code: string;
      label_clinical: string;
      atc_code: string | null;
      cim_code: string | null;
      category: string | null;
    }[];

    for (const r of rows) {
      resolved.push({
        code: r.code,
        // The clinical label is snapshotted onto the row: an allergy must stay
        // readable even if the catalogue entry is later renamed or retired.
        text: r.label_clinical,
        atcCode: r.atc_code,
        cimCode: r.cim_code,
        allergenType:
          r.category === "medicament"
            ? "medication"
            : r.category === "aliment"
              ? "food"
              : r.category === "mediu"
                ? "environmental"
                : "other",
      });
    }
    // A code the catalogue does not know is DROPPED, not invented. Silently
    // fabricating an allergen from an unrecognised code would be worse than
    // losing it — the raw answer survives in intake_responses either way.
  }

  for (const text of free) {
    resolved.push({
      code: null,
      text,
      atcCode: null,
      cimCode: null,
      allergenType: "other",
    });
  }

  return resolved;
}

/** Log an uncoded entry so recurrence can drive platform curation (§4.4). */
async function logUncoded(practiceId: string, rawTexts: string[]) {
  for (const raw of rawTexts) {
    await db1.execute(sql`
      INSERT INTO tier1.terminology_uncoded
        (terminology_code, practice_id, raw_text, normalised_text)
      VALUES ('allergen', ${practiceId}, ${raw},
              lower(public.f_unaccent(${raw})))
      ON CONFLICT (terminology_code, practice_id, normalised_text)
      DO UPDATE SET occurrences = tier1.terminology_uncoded.occurrences + 1,
                    last_seen_at = NOW()
    `);
  }
}

/**
 * Create patient_allergy rows for the allergy-typed answers in a submitted
 * intake. Returns how many landed; never throws.
 */
export async function projectIntakeDeclarations(params: {
  practiceId: string;
  patientId: string;
  schema: FormSchema;
  values: Record<string, unknown>;
}): Promise<{ allergies: number }> {
  const entries = catalogueAnswers(params.schema, params.values, "allergy");
  if (entries.length === 0) return { allergies: 0 };

  const resolved = await resolveAllergens(entries);
  if (resolved.length === 0) return { allergies: 0 };

  await logUncoded(
    params.practiceId,
    resolved.filter((r) => r.code === null).map((r) => r.text),
  );

  let landed = 0;
  await runWithAuditedSystemContext(
    params.practiceId,
    {
      action: "patient.allergy.write",
      resourceTable: "tier2.patient_allergy",
      patientId: params.patientId,
    },
    async (tx) => {
      for (const a of resolved) {
        // ON CONFLICT DO NOTHING against the partial unique index: a patient
        // re-declaring the same allergen at the next visit must not create a
        // duplicate row, and must not overwrite a physician's confirmation.
        const rows = (await tx.execute(sql`
          INSERT INTO tier2.patient_allergy
            (patient_id, practice_id, allergen_code, allergen_text, allergen_type,
             atc_code, cim_code, source)
          VALUES (${params.patientId}, ${params.practiceId}, ${a.code}, ${a.text},
                  ${a.allergenType}, ${a.atcCode}, ${a.cimCode}, 'patient_declared')
          ON CONFLICT DO NOTHING
          RETURNING id
        `)) as unknown as { id: string }[];
        landed += rows.length;
      }
    },
  );

  return { allergies: landed };
}
