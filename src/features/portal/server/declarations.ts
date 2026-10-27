import "server-only";

import { sql } from "drizzle-orm";

import { FREE_TEXT_PREFIX } from "@/features/forms/safety-types";
import { labelForCode } from "@/features/forms/server/terminology";
import {
  runWithAuditedPatientContext,
  type PatientPortalContext,
} from "@/lib/db/session";

// The patient's declaration actions (W10, spec §10.2).
//
// ── WHAT A DECLARATION IS, AND IS NOT ──────────────────────────────────────
// §10.3: "Patient input creates DECLARATIONS, never confirmed record."
// Everything here writes rows marked source='patient_declared' with no
// confirming physician. The 0070 RLS policies pin both, so this module setting
// them is belt to the database's braces — an application is a place to forget.
//
// ── 🔴 THE ONE DELIBERATE EXCEPTION ────────────────────────────────────────
// §10.3: "a declared allergy is surfaced at prescribing while still
// unconfirmed, visibly marked as such. Safety signals are not gated behind
// confirmation."
//
// That is not implemented HERE — it is implemented by
// listAllergiesForPrescribing (W3) having no confirmed_at predicate. This
// module only creates the row that function already knows how to surface, and
// the separation is the point: the safety behaviour lives at the READ side, so
// no writer can accidentally opt out of it.
//
// ── CONTROLLED LISTS, NOT FREE CLINICAL TEXT ───────────────────────────────
// §10.2's closing line: "Declarations are made BY SELECTING FROM CONTROLLED
// LISTS (§4), never by typing free clinical text — except through the marked
// 'other, specify' escape hatch." Every declaration below takes a terminology
// CODE. The escape hatch is the FREE_TEXT_PREFIX marker W2 established, so an
// uncoded entry stays visibly uncoded rather than being auto-mapped to a near
// match a patient did not choose.

export type DeclarationFailure = {
  code: "VALIDATION" | "GONE";
  message: string;
};

const fail = (code: DeclarationFailure["code"], message: string) =>
  ({ ok: false as const, error: { code, message } });

/** A controlled-list selection, or a marked "other, specify" entry. */
function splitSelection(value: string): { code: string | null; freeText: string | null } {
  if (value.startsWith(FREE_TEXT_PREFIX)) {
    const text = value.slice(FREE_TEXT_PREFIX.length).trim();
    return { code: null, freeText: text === "" ? null : text };
  }
  const code = value.trim();
  return { code: code === "" ? null : code, freeText: null };
}

/**
 * Declare an allergy (§10.2 row 2).
 *
 * 🔴 The highest-consequence write a patient can make in this product: the row
 * reaches the prescribing surface immediately, before any physician has seen
 * it. That is deliberate and is why this is a DIRECT write rather than a
 * proposal — a patient who declares a penicillin allergy the evening before a
 * visit must not have it sitting in a review queue when the prescription is
 * written.
 */
export async function declareAllergy(
  ctx: PatientPortalContext,
  input: {
    /** A Persoană în grijă of the account (#82); the holder when absent. */
    patientId?: string;
    practiceId: string;
    selection: string;
    /**
     * Optional override. Normally OMITTED: the label is resolved server-side
     * from the terminology, because the picker's onChange returns codes and a
     * client that stored what it had would write "atc_J01C" into
     * allergen_text — the column a prescribing banner renders.
     *
     * 0060 makes allergen_text NOT NULL even for a coded entry, so an allergy
     * stays readable if the terminology is later revised or the code retired
     * (the same reasoning as the prescription line's commercial_name snapshot).
     */
    label?: string;
    reaction?: string | null;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: DeclarationFailure }> {
  const { code, freeText } = splitSelection(input.selection);
  if (!code && !freeText) return fail("VALIDATION", "Selectați un alergen.");

  // A CODED entry gets its label from the terminology, never from the client.
  // Refusing an unknown code is the point: an allergen the controlled list
  // does not contain must not enter the record dressed as a coded one.
  let resolved = input.label?.trim() || freeText || "";
  if (code && !input.label) {
    const label = await labelForCode({
      terminology: "allergen",
      code,
      practiceId: input.practiceId,
    });
    if (!label) return fail("VALIDATION", "Alergenul selectat nu există în listă.");
    resolved = label;
  }
  const allergenText = resolved.trim();
  if (allergenText === "") {
    return fail("VALIDATION", "Denumirea alergenului este obligatorie.");
  }

  const rows = await runWithAuditedPatientContext(
    ctx,
    {
      action: "patient_allergy.write",
      resourceTable: "tier2.patient_allergy",
    },
    async (tx, patient) =>
      (await tx.execute(sql`
        insert into tier2.patient_allergy
          (patient_id, practice_id, allergen_code, allergen_text, reaction_text,
           status, source)
        values (${patient.id}, ${input.practiceId}, ${code}, ${allergenText},
                ${input.reaction ?? null}, 'active', 'patient_declared')
        returning id
      `)) as unknown as { id: string }[],
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  const id = rows?.[0]?.id;
  // ⚠️ A POLICY REFUSAL RAISES, it does not return zero rows — 0073's
  // portal_patient_at_practice() gate is a WITH CHECK, so an insert for a
  // practice the patient does not attend throws. Catching to null here is what
  // turns that into the ordinary envelope; without it the action layer would
  // surface a raw Postgres error to a patient.
  //
  // Same message for "refused" and "not found": nothing an attacker can use to
  // tell a practice they are barred from apart from one that does not exist.
  return id ? { ok: true, id } : fail("GONE", "Cabinetul nu a fost găsit.");
}

/** Declare a condition, procedure, family history entry or risk factor. */
export async function declareHistoryItem(
  ctx: PatientPortalContext,
  input: {
    /** A Persoană în grijă of the account (#82); the holder when absent. */
    patientId?: string;
    practiceId: string;
    // The categories 0060 actually defines — not a parallel vocabulary. A
    // portal-only category list would drift from the one the physician surface
    // reads, and the two would silently disagree about what "condition" means.
    category:
      | "family"
      | "personal_pathological"
      | "personal_physiological"
      | "surgical"
      | "risk_factor"
      | "immunisation";
    selection: string;
    /** What the patient chose, as text. Required — 0060's `description`. */
    description: string;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: DeclarationFailure }> {
  const { code, freeText } = splitSelection(input.selection);
  if (!code && !freeText) return fail("VALIDATION", "Selectați o intrare.");
  const description = (input.description || freeText || "").trim();
  if (description === "") return fail("VALIDATION", "Descrierea este obligatorie.");

  const rows = await runWithAuditedPatientContext(
    ctx,
    {
      action: "patient_history.write",
      resourceTable: "tier2.patient_history_item",
    },
    async (tx, patient) =>
      (await tx.execute(sql`
        insert into tier2.patient_history_item
          (patient_id, practice_id, category, item_code, description,
           status, source)
        values (${patient.id}, ${input.practiceId}, ${input.category},
                ${code}, ${description}, 'active', 'patient_declared')
        returning id
      `)) as unknown as { id: string }[],
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  const id = rows?.[0]?.id;
  // See declareAllergy: a 0073 policy refusal raises rather than returning
  // zero rows.
  return id ? { ok: true, id } : fail("GONE", "Cabinetul nu a fost găsit.");
}

/**
 * Declare current medication (§10.2 row 4).
 *
 * ⚠️ A patient's medication declaration is NOT a prescription and can never
 * become one. tier2.patient_medication is a separate table from
 * tier2.prescription_line, and nothing projects between them — a physician
 * reading this declaration prescribes afresh, through the review path with its
 * per-line confirmation.
 */
export async function declareMedication(
  ctx: PatientPortalContext,
  input: {
    /** A Persoană în grijă of the account (#82); the holder when absent. */
    patientId?: string;
    practiceId: string;
    name: string;
    dose?: string | null;
    frequency?: string | null;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: DeclarationFailure }> {
  const name = input.name.trim();
  if (name === "") return fail("VALIDATION", "Denumirea este obligatorie.");

  const rows = await runWithAuditedPatientContext(
    ctx,
    {
      action: "patient_medication.write",
      resourceTable: "tier2.patient_medication",
    },
    async (tx, patient) =>
      (await tx.execute(sql`
        insert into tier2.patient_medication
          (patient_id, practice_id, free_text, dose, frequency, status, source)
        values (${patient.id}, ${input.practiceId}, ${name},
                ${input.dose ?? null}, ${input.frequency ?? null},
                'active', 'patient_declared')
        returning id
      `)) as unknown as { id: string }[],
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  const id = rows?.[0]?.id;
  // See declareAllergy: a 0073 policy refusal raises rather than returning
  // zero rows.
  return id ? { ok: true, id } : fail("GONE", "Cabinetul nu a fost găsit.");
}

/**
 * Declare a supplement (§10.2 row 4).
 *
 * ⚠️ A SEPARATE ENTITY FROM MEDICATION, and separate on purpose (medicines
 * brief §8, W3's exit criterion: "supplements cannot reach a prescription
 * field"). tier2.patient_supplement has no confirmation columns at all, so
 * there is no state in which a supplement becomes prescribable — the absence
 * is the enforcement.
 */
export async function declareSupplement(
  ctx: PatientPortalContext,
  input: { patientId?: string; practiceId: string; name: string; dose?: string | null },
): Promise<{ ok: true; id: string } | { ok: false; error: DeclarationFailure }> {
  const name = input.name.trim();
  if (name === "") return fail("VALIDATION", "Denumirea este obligatorie.");

  const rows = await runWithAuditedPatientContext(
    ctx,
    {
      action: "patient_supplement.write",
      resourceTable: "tier2.patient_supplement",
    },
    async (tx, patient) =>
      (await tx.execute(sql`
        insert into tier2.patient_supplement
          (patient_id, practice_id, free_text, dose, status, source)
        values (${patient.id}, ${input.practiceId}, ${name},
                ${input.dose ?? null}, 'active', 'patient_declared')
        returning id
      `)) as unknown as { id: string }[],
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  const id = rows?.[0]?.id;
  // See declareAllergy: a 0073 policy refusal raises rather than returning
  // zero rows.
  return id ? { ok: true, id } : fail("GONE", "Cabinetul nu a fost găsit.");
}

/**
 * Propose a change to identity or demographics (§3.6 patient_proposed_update).
 *
 * ⚠️ A PROPOSAL, NOT A WRITE, and the asymmetry with declareAllergy above is
 * the whole design. A declared allergy writes a real row because it must reach
 * prescribing immediately. Identity does the opposite: every other record is
 * keyed to it, so a patient editing their own CNP in place could silently
 * re-point their entire record. The physician reconciles.
 */
export async function proposeUpdate(
  ctx: PatientPortalContext,
  input: {
    /** A Persoană în grijă of the account (#82); the holder when absent. */
    patientId?: string;
    practiceId: string;
    target: "allergy" | "medication" | "history" | "demographics" | "supplement";
    payload: Record<string, unknown>;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: DeclarationFailure }> {
  const rows = await runWithAuditedPatientContext(
    ctx,
    {
      action: "patient_proposed_update.write",
      resourceTable: "tier2.patient_proposed_update",
    },
    async (tx, patient) =>
      (await tx.execute(sql`
        insert into tier2.patient_proposed_update
          (patient_id, practice_id, target, payload, status)
        values (${patient.id}, ${input.practiceId}, ${input.target},
                ${JSON.stringify(input.payload)}::jsonb, 'pending')
        returning id
      `)) as unknown as { id: string }[],
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  const id = rows?.[0]?.id;
  // See declareAllergy: a 0073 policy refusal raises rather than returning
  // zero rows.
  return id ? { ok: true, id } : fail("GONE", "Cabinetul nu a fost găsit.");
}

/**
 * Grant a consent from the portal (§10.2 row 8).
 *
 * ⚠️ RECORDING CONSENT IS REFUSED HERE. Law 46/2003 requires it to be
 * collected in the office at the visit (§11.1, and W9's in_office_only
 * assignment flag). A portal grant would be exactly the remote collection the
 * law forbids — and the 0070 policy pins method='portal', so it could not even
 * disguise itself as an in-office signature.
 */
export async function grantConsent(
  ctx: PatientPortalContext,
  input: {
    /** A Persoană în grijă of the account (#82); the holder when absent. */
    patientId?: string;
    practiceId: string;
    kind: "gdpr_contact" | "gdpr_health_data";
    formTemplateVersionId?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: DeclarationFailure }> {
  const rows = await runWithAuditedPatientContext(
    ctx,
    { action: "consent.write", resourceTable: "tier2.consents" },
    async (tx, patient) =>
      (await tx.execute(sql`
        insert into tier2.consents
          (patient_id, practice_id, kind, granted_at, method,
           form_template_version_id)
        values (${patient.id}, ${input.practiceId}, ${input.kind}, now(),
                'portal', ${input.formTemplateVersionId ?? null})
        returning id
      `)) as unknown as { id: string }[],
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  return rows?.[0]
    ? { ok: true }
    : fail("GONE", "Cabinetul nu a fost găsit.");
}

/**
 * Revoke a consent (§10.2 row 8, GDPR Art. 7(3)).
 *
 * ⚠️ Withdrawal must be as easy as granting was. There is no confirmation
 * step, no reason required, and no path by which the practice can refuse it —
 * and W9's assignment engine treats a revoked consent as ANSWERED, so the
 * patient is not re-asked at their next booking. The two halves are what make
 * the right real rather than nominal.
 */
export async function revokeConsent(
  ctx: PatientPortalContext,
  input: { patientId?: string; practiceId: string; kind: string },
): Promise<{ ok: true; revoked: number } | { ok: false; error: DeclarationFailure }> {
  const rows = await runWithAuditedPatientContext(
    ctx,
    { action: "consent.write", resourceTable: "tier2.consents" },
    async (tx, patient) =>
      (await tx.execute(sql`
        update tier2.consents
        set revoked_at = now()
        where patient_id = ${patient.id}
          and practice_id = ${input.practiceId}
          and kind = ${input.kind}
          and revoked_at is null
        returning id
      `)) as unknown as { id: string }[],
    undefined,
    { patientId: input.patientId },
  );
  return { ok: true, revoked: rows?.length ?? 0 };
}
