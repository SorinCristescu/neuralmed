// Safety-type registry (W2). Spec: docs/patient-record-implementation-en.md
// §3.5 — "The safety behaviour travels with the type — a practice cannot build
// an unsafe form."
//
// WHY THIS MODULE EXISTS. Before it, `safetyType` was a label and nothing else:
// the scribe review pane re-derived its meaning with `if (field.safetyType ===
// ...)` in six places, and the SHARED renderer (FieldInput) never read it at
// all. The consequence was that the same field, in the same schema, was a
// hard-gated per-line confirmation flow in the review pane and a plain text box
// in the patient intake — the unauthenticated-token surface where it matters
// most (audit finding S-2).
//
// The fix is not "add a branch to FieldInput". It is to make the *policy* a
// value that every surface must consult, so a new surface cannot forget one.
//
// ⚠️ THE RULE: a safety type must never SILENTLY render as its base input type.
// It renders as a real catalogue picker, or it renders as an explicitly marked
// declaration, or it refuses. Silence is the failure mode this registry exists
// to remove.

import type { FormField } from "@/features/forms/schema";

/**
 * Marks an "other, specify" entry (§4.4) inside a catalogue field's value
 * array. An uncoded entry must never be indistinguishable from a code — the
 * server tells them apart by this prefix and logs the uncoded ones to
 * tier1.terminology_uncoded rather than auto-mapping them to a near match.
 *
 * Lives here rather than in the picker component because BOTH sides need it:
 * the client writes it, the server reads it.
 */
export const FREE_TEXT_PREFIX = "free:";

export type FormSurface =
  /** Physician-authenticated: the cabinet app and the builder preview. */
  | "cabinet"
  /** Patient-facing: pre-visit intake, portal, and the in-office kiosk. */
  | "patient";

export type SafetyRendering =
  /**
   * Bound to a controlled catalogue. The stored value is a code, and the
   * component enforces selection — free text cannot be committed.
   */
  | { kind: "catalogue"; catalogue: "allergen"; perLineConfirmation: false }
  /**
   * Free text that is HONESTLY MARKED as an unbound declaration. Used where a
   * catalogue-bound component does not exist on this surface yet. The point is
   * that the user is told the value is not coded — the old behaviour rendered
   * the identical input and said nothing.
   */
  | { kind: "declared"; notice: string }
  /** Structurally refused on this surface, with a reason the user can read. */
  | { kind: "unsupported"; reason: string };

type SafetyPolicy = {
  /**
   * Shown to the authoring physician in the builder. ⚠️ Only ever describe
   * behaviour the runtime actually performs — `red_flag` once promised an
   * escalation that did not exist (audit W0-1), which is why W0 removed its
   * entry entirely rather than soften the wording. Describe less than the
   * runtime does, never more.
   */
  builderExplanation: string;
  surfaces: Record<FormSurface, SafetyRendering>;
};

const POLICIES: Record<string, SafetyPolicy> = {
  icd10: {
    builderExplanation:
      "Doar coduri din nomenclator — AI propune termeni de căutare, niciodată coduri.",
    surfaces: {
      // The catalogue-bound picker lives on the scribe review surface
      // (Icd10Combobox), which owns its own persistence to a visit draft. In a
      // plain form it is not bound — say so rather than look identical to it.
      cabinet: {
        kind: "declared",
        notice: "Text liber — codificarea ICD-10 se face la confirmarea notei.",
      },
      // A patient never codes a diagnosis. Spec §10.2: patients declare
      // conditions from the `condition` terminology, not from ICD-10.
      patient: {
        kind: "unsupported",
        reason:
          "Câmpurile de diagnostic ICD-10 nu pot fi completate de pacient. Folosiți o listă de afecțiuni.",
      },
    },
  },
  medication: {
    builderExplanation:
      "Fiecare linie de medicație se confirmă individual înainte de a intra în notă.",
    surfaces: {
      cabinet: {
        kind: "declared",
        notice: "Text liber — confirmarea per linie se face în revizuirea notei.",
      },
      // Spec §10.2 explicitly allows a patient to declare current medication.
      // It lands as a declaration, never as confirmed record.
      patient: {
        kind: "declared",
        notice: "Declarație — medicul o va confirma la consultație.",
      },
    },
  },
  allergy: {
    builderExplanation:
      "Alergiile se aleg dintr-o listă controlată și sunt afișate la prescriere.",
    surfaces: {
      cabinet: { kind: "catalogue", catalogue: "allergen", perLineConfirmation: false },
      patient: { kind: "catalogue", catalogue: "allergen", perLineConfirmation: false },
    },
  },
  // W7 — restored, WITH the escalation this time.
  //
  // ⚠️ THE HISTORY MATTERS FOR ANYONE EDITING THIS ENTRY. `red_flag` sat in
  // SAFETY_TYPES from the beginning with the builder hint "orice valoare
  // pozitivă escaladează către medic" and NO escalation code anywhere in the
  // product (audit W0-1). W0 removed the entry rather than the type, so stored
  // schemas kept validating while the field rendered as explicitly refused.
  //
  // It is back because the routing now exists and is tested end to end:
  // features/forms/red-flags.ts detects, server/escalate.ts creates a
  // clinically-scoped physician task via createSystemTask, and
  // NON_DISABLEABLE_IN_APP stops a member switching the durable channel off.
  //
  // The explanation below says only what the runtime does. It does NOT promise
  // a response time — the SLA is still undefined (audit I-8) and inventing one
  // in builder copy is exactly how the original defect was born.
  red_flag: {
    builderExplanation:
      "Un răspuns marcat creează o sarcină pentru medicul curant, imediat după trimiterea formularului.",
    surfaces: {
      // On the physician's own surface the field is an ordinary input: a
      // physician recording a finding is not escalating it to themselves.
      cabinet: {
        kind: "declared",
        notice: "Un răspuns marcat aici escaladează către medicul curant.",
      },
      // The surface the type exists for. The patient is told plainly that a
      // marked answer reaches their physician — the alternative is a field
      // that silently reports them, which is worse than no field.
      patient: {
        kind: "declared",
        notice:
          "Dacă marcați acest răspuns, medicul dumneavoastră este anunțat.",
      },
    },
  },
};

/**
 * The rendering policy for a field on a surface. Returns null for a field with
 * no safety type — the ordinary case, rendered as its base input type.
 *
 * A safety type with no policy entry is treated as UNSUPPORTED rather than
 * falling through to the base input. That is deliberate: a type added to
 * SAFETY_TYPES without a policy should fail loudly, not quietly become a
 * textbox. `red_flag` was exactly such a type between W0 and W7: it validated,
 * so stored schemas kept working, but it rendered as refused for want of the
 * escalation routing the builder used to promise. It has a policy again now
 * that the routing exists — the entry above, not this paragraph, is the proof.
 */
export function safetyRenderingFor(
  field: Pick<FormField, "safetyType">,
  surface: FormSurface,
): SafetyRendering | null {
  if (!field.safetyType) return null;
  const policy = POLICIES[field.safetyType];
  if (!policy) {
    return {
      kind: "unsupported",
      reason: `Tipul de siguranță „${field.safetyType}” nu are încă o implementare.`,
    };
  }
  return policy.surfaces[surface];
}

/** Builder copy. Only safety types the runtime enforces appear here. */
export function builderExplanationFor(safetyType: string): string | null {
  return POLICIES[safetyType]?.builderExplanation ?? null;
}

/** The safety types that have a policy — i.e. are offerable in the builder. */
export const IMPLEMENTED_SAFETY_TYPES = Object.keys(POLICIES);
