import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// Patient allergies (W3, migration 0060). Closes audit finding X-2.
//
// ⚠️ THE RULE THAT MAKES THIS MODULE DIFFERENT FROM EVERY OTHER CLINICAL READ
// (spec §4.5, §7 rule 7):
//
//     A declared allergy is surfaced at prescribing EVEN WHEN UNCONFIRMED.
//
// Everywhere else in this system `confirmed_at IS NULL` means "not record, so
// not shown". Here it means "shown, and visibly marked as a patient
// declaration". The specification states the reason better than this comment
// can: "The confirmation gate governs what becomes *record*; it must never
// suppress a *safety signal*."
//
// Concretely: hiding a declared penicillin allergy because a physician has not
// yet clicked would be a patient-safety defect. `listAllergiesForPrescribing`
// therefore has NO confirmed_at predicate, and must never grow one.

export type AllergyForPrescribing = {
  id: string;
  /** Terminology identity, or null for a free-text "other, specify" entry. */
  allergenCode: string | null;
  /** Always populated, coded or not — a row must never render blank. */
  allergenText: string;
  allergenType: string;
  atcCode: string | null;
  cimCode: string | null;
  reactionText: string | null;
  severity: string | null;
  /** false ⇒ render the "declarat de pacient, neconfirmat" marker. */
  confirmed: boolean;
  source: string;
};

/**
 * Every active allergy for this patient at this practice — the prescribing
 * safety list.
 *
 * Ordering is clinical, not alphabetical: anaphylaxis first, because the list
 * may be truncated in a narrow UI and the row that must not be missed should
 * never be the row that scrolls off.
 */
export async function listAllergiesForPrescribing(
  ctx: PracticeContext,
  patientId: string,
): Promise<AllergyForPrescribing[]> {
  return runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient.allergy.read",
      resourceTable: "tier2.patient_allergy",
      patientId,
    },
    async (tx) => {
      const rows = (await tx.execute(sql`
        SELECT id, allergen_code, allergen_text, allergen_type, atc_code, cim_code,
               reaction_text, severity, confirmed_at, source
        FROM tier2.patient_allergy
        WHERE patient_id = ${patientId} AND status = 'active'
        ORDER BY
          CASE severity
            WHEN 'anaphylaxis' THEN 0
            WHEN 'severe'      THEN 1
            WHEN 'moderate'    THEN 2
            WHEN 'mild'        THEN 3
            ELSE 4
          END,
          allergen_text
      `)) as unknown as {
        id: string;
        allergen_code: string | null;
        allergen_text: string;
        allergen_type: string;
        atc_code: string | null;
        cim_code: string | null;
        reaction_text: string | null;
        severity: string | null;
        confirmed_at: Date | null;
        source: string;
      }[];

      return rows.map((r) => ({
        id: r.id,
        allergenCode: r.allergen_code,
        allergenText: r.allergen_text,
        allergenType: r.allergen_type,
        atcCode: r.atc_code,
        cimCode: r.cim_code,
        reactionText: r.reaction_text,
        severity: r.severity,
        // NOT a filter — a flag. See the module header.
        confirmed: r.confirmed_at !== null,
        source: r.source,
      }));
    },
  );
}

/**
 * Record an allergy. Patient-declared rows land unconfirmed by construction:
 * a caller cannot confirm on the patient's behalf, because `confirmedBy` is
 * not a parameter. Confirmation is a separate, physician-only action.
 */
export async function recordAllergyForContext(
  ctx: PracticeContext,
  input: {
    patientId: string;
    allergenCode?: string | null;
    allergenText: string;
    allergenType?: string;
    atcCode?: string | null;
    cimCode?: string | null;
    reactionCode?: string | null;
    reactionText?: string | null;
    /** ⚠️ Physician-recorded only. Never derived from the reaction text. */
    severity?: string | null;
    source: "physician" | "patient_declared" | "migration" | "external";
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const text = input.allergenText.trim();
  if (!text) return { ok: false, error: "Alergenul trebuie numit." };

  return runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient.allergy.write",
      resourceTable: "tier2.patient_allergy",
      patientId: input.patientId,
    },
    async (tx) => {
      const rows = (await tx.execute(sql`
        INSERT INTO tier2.patient_allergy
          (patient_id, practice_id, allergen_code, allergen_text, allergen_type,
           atc_code, cim_code, reaction_code, reaction_text, severity, source, recorded_by)
        VALUES (
          ${input.patientId}, ${ctx.practiceId}, ${input.allergenCode ?? null}, ${text},
          ${input.allergenType ?? "other"}, ${input.atcCode ?? null}, ${input.cimCode ?? null},
          ${input.reactionCode ?? null}, ${input.reactionText ?? null},
          ${input.severity ?? null}, ${input.source}, ${ctx.memberId ?? null}
        )
        ON CONFLICT DO NOTHING
        RETURNING id
      `)) as unknown as { id: string }[];

      if (rows.length === 0) {
        return { ok: false as const, error: "Alergia este deja înregistrată." };
      }
      return { ok: true as const, id: rows[0].id };
    },
  );
}

/**
 * Physician confirmation — turns a declaration into record. Note what this
 * does NOT do: it does not make the allergy visible. It was already visible.
 */
export async function confirmAllergyForContext(
  ctx: PracticeContext,
  allergyId: string,
): Promise<{ ok: boolean }> {
  return runWithAuditedPracticeContext(
    ctx,
    { action: "patient.allergy.confirm", resourceTable: "tier2.patient_allergy" },
    async (tx) => {
      await tx.execute(sql`
        UPDATE tier2.patient_allergy
        SET confirmed_by = ${ctx.memberId ?? null}, confirmed_at = NOW()
        WHERE id = ${allergyId} AND confirmed_at IS NULL
      `);
      return { ok: true };
    },
  );
}

/**
 * Deactivate (resolve/refute). §7 rule 8: never silent — a physician and a
 * reason are both required, and the database rejects the row without them, so
 * this signature cannot be widened by accident.
 */
export async function deactivateAllergyForContext(
  ctx: PracticeContext,
  input: { allergyId: string; status: "resolved" | "refuted"; reason: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: "Dezactivarea unei alergii cere un motiv." };
  if (!ctx.memberId) return { ok: false, error: "Acțiune permisă doar unui membru." };

  return runWithAuditedPracticeContext(
    ctx,
    // `.write`, not a new `.deactivate` verb: AuditAction is a deliberately
    // closed set of four (read/write/confirm/delete) and widening a compliance
    // taxonomy is not a side effect of adding a feature. The attribution §7
    // rule 8 demands is already structural — deactivated_by, deactivated_at
    // and deactivation_reason are NOT NULL-enforced on the row itself, which
    // is stronger evidence than an audit verb.
    { action: "patient.allergy.write", resourceTable: "tier2.patient_allergy" },
    async (tx) => {
      await tx.execute(sql`
        UPDATE tier2.patient_allergy
        SET status = ${input.status},
            deactivated_by = ${ctx.memberId},
            deactivated_at = NOW(),
            deactivation_reason = ${reason}
        WHERE id = ${input.allergyId} AND status = 'active'
      `);
      return { ok: true as const };
    },
  );
}
