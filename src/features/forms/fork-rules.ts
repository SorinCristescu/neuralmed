import type { FormField, FormSchema } from "@/features/forms/schema";

// The extension rule — "add, never weaken" (W8, spec §5.3 :768-782).
//
// This is the enforcement of the platform's central promise — *a practice
// cannot build an unsafe form* — extended from a single form to the whole
// inherited library.
//
// ── WHAT A FORK MAY DO ─────────────────────────────────────────────────────
//   add fields, sections and options;
//   reorder and relabel NON-CORE fields;
//   change its own wording outside statutory forms.
//
// ── WHAT A FORK MAY NOT DO ─────────────────────────────────────────────────
//   remove or retype a field listed in locked_field_keys;
//   weaken a safety type — an icd10 field becoming plain text, a medication
//     field losing per-line confirmation;
//   drop a legalCore marker off vetted consent wording;
//   alter a statutory CNAS form's layout (that one is enforced upstream, by
//     issueGuard in documents/server/issue.ts — a document body is not a
//     FormSchema and never reaches this module).
//
// ── WHY THE RULE IS A PURE FUNCTION ────────────────────────────────────────
// It has to hold in three places that would otherwise each re-derive it: the
// builder's save, the builder's publish, and any future import path. A
// predicate they all call is the same argument the safety-type registry made
// in W2 — the audit found that logic triplicated across the review surface and
// silently divergent (finding R-2). One copy, or three that drift.

/**
 * The inherited core of a starter schema — the keys a fork may not remove or
 * retype.
 *
 * ⚠️ DERIVED, NOT HAND-MAINTAINED. It is exactly the set §5.3's two "may not"
 * bullets protect:
 *
 *   · fields carrying a safetyType — the icd10/medication/allergy/red_flag
 *     behaviour travels with the type (§3.5), so removing the field or
 *     changing its type removes the behaviour;
 *   · fields marked legalCore — vetted consent wording, whose whole value is
 *     that a practice did not write it.
 *
 * Computing it means a new platform template cannot ship with an empty lock
 * list by omission, which is what a hand-maintained array would eventually do.
 */
export function deriveLockedKeys(schema: FormSchema): string[] {
  return schema.fields
    .filter((f) => f.safetyType !== undefined || f.legalCore === true)
    .map((f) => f.key)
    .sort();
}

export type ForkViolation = {
  kind:
    | "locked_field_removed"
    | "locked_field_retyped"
    | "safety_type_weakened"
    | "legal_core_dropped";
  fieldKey: string;
  message: string;
};

export type ForkCheck =
  | { ok: true }
  | { ok: false; violations: ForkViolation[] };

/**
 * May this candidate schema replace `original` in a fork?
 *
 * `lockedKeys` is the fork's stored locked_field_keys — NOT recomputed from
 * `original`, deliberately. If it were recomputed, a fork could weaken a field
 * in one save (making it no longer safety-typed, hence no longer "core") and
 * remove it in the next, with each step passing on its own. The lock is what
 * was inherited, and it does not move.
 */
export function validateFork(input: {
  original: FormSchema;
  candidate: FormSchema;
  lockedKeys: readonly string[];
}): ForkCheck {
  const violations: ForkViolation[] = [];
  const originalByKey = new Map(input.original.fields.map((f) => [f.key, f]));
  const candidateByKey = new Map(input.candidate.fields.map((f) => [f.key, f]));

  for (const key of input.lockedKeys) {
    const before = originalByKey.get(key);
    const after = candidateByKey.get(key);
    // A locked key absent from the ORIGINAL is a bookkeeping error, not a
    // practice's fault — skip rather than blame the fork for it.
    if (!before) continue;

    if (!after) {
      violations.push({
        kind: "locked_field_removed",
        fieldKey: key,
        message: `Câmpul „${before.label}” face parte din nucleul moștenit și nu poate fi șters.`,
      });
      continue;
    }

    if (after.type !== before.type) {
      violations.push({
        kind: "locked_field_retyped",
        fieldKey: key,
        message: `Câmpul „${before.label}” nu își poate schimba tipul (${before.type} → ${after.type}).`,
      });
    }

    if (before.safetyType && after.safetyType !== before.safetyType) {
      // Covers both directions the spec names: dropped entirely (icd10 →
      // undefined) and swapped for another (medication → allergy). Either way
      // the behaviour the platform attached to this field is gone.
      violations.push({
        kind: "safety_type_weakened",
        fieldKey: key,
        message: after.safetyType
          ? `Câmpul „${before.label}” nu poate schimba tipul de siguranță (${before.safetyType} → ${after.safetyType}).`
          : `Câmpul „${before.label}” nu poate pierde tipul de siguranță „${before.safetyType}”.`,
      });
    }

    if (before.legalCore === true && after.legalCore !== true) {
      violations.push({
        kind: "legal_core_dropped",
        fieldKey: key,
        message: `Clauza „${before.label}” are text juridic verificat și nu poate fi marcată ca text obișnuit.`,
      });
    }
  }

  return violations.length === 0 ? { ok: true } : { ok: false, violations };
}

/**
 * What the fork added on top of its origin — stored as `divergence`, shown
 * when the practice decides whether to merge an upstream update.
 *
 * Keys only, not a full diff: a physician deciding whether to take an upstream
 * change needs to know what they would be reconciling against, and a JSON diff
 * answers a different question than the one they are asking.
 */
export function describeDivergence(
  original: FormSchema,
  current: FormSchema,
): { added: string[]; removed: string[]; relabelled: string[] } {
  const originalByKey = new Map(original.fields.map((f) => [f.key, f]));
  const currentByKey = new Map(current.fields.map((f) => [f.key, f]));

  const added = [...currentByKey.keys()].filter((k) => !originalByKey.has(k));
  const removed = [...originalByKey.keys()].filter((k) => !currentByKey.has(k));
  const relabelled = [...currentByKey.entries()]
    .filter(([k, f]) => {
      const before = originalByKey.get(k);
      return before !== undefined && before.label !== f.label;
    })
    .map(([k]) => k);

  return { added: added.sort(), removed: removed.sort(), relabelled: relabelled.sort() };
}

/**
 * Does an upstream version change a safety type on a core field?
 *
 * §5.5's SECOND auto-merge category. Unlike the first (a legally mandated
 * consent text, which no diff can detect and which an operator therefore
 * marks), this one IS detectable: a safety type on a locked field either
 * changed between two platform versions or it did not.
 *
 * ⚠️ It returns true only for a CORRECTION — a field GAINING or CHANGING a
 * safety type. A platform version that REMOVES one is not a correction to be
 * force-merged into every practice; it is a weakening, and it goes through the
 * ordinary ask-first path like everything else.
 */
export function isSafetyTypeCorrection(
  previous: FormSchema,
  next: FormSchema,
): boolean {
  const prevByKey = new Map(previous.fields.map((f) => [f.key, f]));
  return next.fields.some((f) => {
    const before = prevByKey.get(f.key);
    if (!before) return false;
    if (f.safetyType === before.safetyType) return false;
    // Gained one, or swapped one for another. Losing one is not a correction.
    return f.safetyType !== undefined;
  });
}

/** Fields a fork added that the platform version does not know about. */
export function addedFields(
  original: FormSchema,
  current: FormSchema,
): FormField[] {
  const originalKeys = new Set(original.fields.map((f) => f.key));
  return current.fields.filter((f) => !originalKeys.has(f.key));
}
