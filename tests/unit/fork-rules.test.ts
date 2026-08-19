import { describe, expect, it } from "vitest";

import {
  addedFields,
  deriveLockedKeys,
  describeDivergence,
  isSafetyTypeCorrection,
  validateFork,
} from "@/features/forms/fork-rules";
import type { FormSchema } from "@/features/forms/schema";
import { STARTERS } from "@/features/forms/starters";

// W8 (spec §5.3, §5.5). "Add, never weaken" — the platform's promise that a
// practice cannot build an unsafe form, extended to the whole library.

const PLATFORM: FormSchema = {
  title: "Notă platformă",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motiv", type: "textarea", required: true },
    {
      key: "diagnostic",
      label: "Diagnostic",
      type: "text",
      required: true,
      safetyType: "icd10",
    },
    {
      key: "tratament",
      label: "Tratament",
      type: "textarea",
      required: false,
      safetyType: "medication",
    },
    {
      key: "acord_date",
      label: "Sunt de acord cu prelucrarea datelor",
      type: "checkbox",
      required: true,
      legalCore: true,
    },
  ],
};

const LOCKED = deriveLockedKeys(PLATFORM);
const fork = (fields: FormSchema["fields"]): FormSchema => ({
  ...PLATFORM,
  fields,
});

describe("deriveLockedKeys — the inherited core", () => {
  it("locks exactly the safety-typed and legalCore fields", () => {
    // §5.3's two "may not" bullets, and nothing else: a plain textarea is the
    // practice's to relabel, reorder or delete.
    expect(LOCKED).toEqual(["acord_date", "diagnostic", "tratament"]);
    expect(LOCKED).not.toContain("motiv");
  });

  it("every shipped starter derives a non-empty core where it should", () => {
    // A platform template shipping with an EMPTY lock list is the failure this
    // derivation prevents — a hand-maintained array would eventually do it by
    // omission, and the fork would then be free to strip the diagnosis field
    // out of a clinical note.
    for (const [key, starter] of Object.entries(STARTERS)) {
      const locked = deriveLockedKeys(starter.schema);
      const hasProtected = starter.schema.fields.some(
        (f) => f.safetyType || f.legalCore,
      );
      expect(locked.length > 0, `${key}`).toBe(hasProtected);
    }
  });

  it("every clinical note and every consent locks something", () => {
    for (const [key, starter] of Object.entries(STARTERS)) {
      if (starter.kind !== "clinical_note" && starter.kind !== "consent") continue;
      expect(deriveLockedKeys(starter.schema).length, key).toBeGreaterThan(0);
    }
  });
});

describe("validateFork — what a fork MAY do", () => {
  it("adds a field", () => {
    const result = validateFork({
      original: PLATFORM,
      candidate: fork([
        ...PLATFORM.fields,
        { key: "camp_nou", label: "Câmp nou", type: "text", required: false },
      ]),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(true);
  });

  it("relabels and reorders a non-core field, and deletes it", () => {
    expect(
      validateFork({
        original: PLATFORM,
        candidate: fork([
          ...PLATFORM.fields.filter((f) => f.key !== "motiv"),
          { key: "motiv", label: "De ce ați venit?", type: "textarea", required: true },
        ]),
        lockedKeys: LOCKED,
      }).ok,
    ).toBe(true);

    expect(
      validateFork({
        original: PLATFORM,
        candidate: fork(PLATFORM.fields.filter((f) => f.key !== "motiv")),
        lockedKeys: LOCKED,
      }).ok,
    ).toBe(true);
  });

  it("relabels a CORE field — the wording is theirs, the behaviour is not", () => {
    const result = validateFork({
      original: PLATFORM,
      candidate: fork(
        PLATFORM.fields.map((f) =>
          f.key === "diagnostic" ? { ...f, label: "Dg. principal" } : f,
        ),
      ),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(true);
  });
});

describe("validateFork — 🔴 what a fork MAY NOT do", () => {
  it("removing a locked field is refused", () => {
    const result = validateFork({
      original: PLATFORM,
      candidate: fork(PLATFORM.fields.filter((f) => f.key !== "diagnostic")),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations[0].kind).toBe("locked_field_removed");
  });

  it("retyping a locked field is refused", () => {
    const result = validateFork({
      original: PLATFORM,
      candidate: fork(
        PLATFORM.fields.map((f) =>
          f.key === "diagnostic" ? { ...f, type: "textarea" as const } : f,
        ),
      ),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations.map((v) => v.kind)).toContain("locked_field_retyped");
  });

  it("🔴 dropping a safety type is refused — an icd10 field cannot become text", () => {
    // The spec's own example (§5.3). Without this, a practice could turn the
    // catalogue-bound diagnosis into free text and every guard downstream —
    // the confirm-time re-validation, the visit_diagnosis projection — would
    // simply have nothing to act on.
    const result = validateFork({
      original: PLATFORM,
      candidate: fork(
        PLATFORM.fields.map((f) =>
          f.key === "diagnostic" ? { ...f, safetyType: undefined } : f,
        ),
      ),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations.map((v) => v.kind)).toContain("safety_type_weakened");
  });

  it("🔴 swapping one safety type for another is refused too", () => {
    // Not just removal: medication → allergy loses per-line confirmation just
    // as thoroughly as dropping the type would.
    const result = validateFork({
      original: PLATFORM,
      candidate: fork(
        PLATFORM.fields.map((f) =>
          f.key === "tratament" ? { ...f, safetyType: "allergy" as const } : f,
        ),
      ),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(false);
  });

  it("🔴 dropping legalCore off vetted consent wording is refused", () => {
    const result = validateFork({
      original: PLATFORM,
      candidate: fork(
        PLATFORM.fields.map((f) =>
          f.key === "acord_date" ? { ...f, legalCore: undefined } : f,
        ),
      ),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations.map((v) => v.kind)).toContain("legal_core_dropped");
  });

  it("🔴 the two-step weakening is refused, because the lock does not move", () => {
    // THE ATTACK THIS DESIGN EXISTS TO STOP. If lockedKeys were recomputed
    // from the CURRENT schema instead of stored at fork time, a practice could
    // weaken in two legal-looking steps:
    //   1. drop the safetyType   → field is no longer "core", so not locked
    //   2. delete the field      → it was not locked, so this passes
    // Because the lock list is what was INHERITED, step 1 already fails, and
    // step 2 fails against the same unchanged list.
    const weakened = fork(
      PLATFORM.fields.map((f) =>
        f.key === "diagnostic" ? { ...f, safetyType: undefined } : f,
      ),
    );
    expect(validateFork({ original: PLATFORM, candidate: weakened, lockedKeys: LOCKED }).ok)
      .toBe(false);

    // And even if step 1 had somehow landed, the stored lock still catches the
    // deletion — recomputing from `weakened` would have returned a shorter list.
    const deleted = fork(weakened.fields.filter((f) => f.key !== "diagnostic"));
    const result = validateFork({
      original: PLATFORM,
      candidate: deleted,
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations.map((v) => v.kind)).toContain("locked_field_removed");
  });

  it("reports every violation at once, not just the first", () => {
    const result = validateFork({
      original: PLATFORM,
      candidate: fork([
        PLATFORM.fields[0],
        { ...PLATFORM.fields[1], safetyType: undefined, type: "textarea" as const },
      ]),
      lockedKeys: LOCKED,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // diagnostic retyped + safety dropped, tratament and acord_date removed.
    expect(result.violations.length).toBeGreaterThanOrEqual(4);
  });
});

describe("§5.5 — classifying an upstream change", () => {
  it("a field GAINING a safety type is a correction", () => {
    const before = fork([
      { key: "diagnostic", label: "Diagnostic", type: "text", required: true },
    ]);
    const after = fork([
      {
        key: "diagnostic",
        label: "Diagnostic",
        type: "text",
        required: true,
        safetyType: "icd10",
      },
    ]);
    expect(isSafetyTypeCorrection(before, after)).toBe(true);
  });

  it("🔴 a field LOSING a safety type is NOT a correction", () => {
    // The asymmetry matters: force-merging a weakening into every practice
    // would use the auto-merge channel — which exists to protect patients — to
    // strip a protection instead. It goes through the ordinary ask-first path.
    const before = fork([
      {
        key: "diagnostic",
        label: "Diagnostic",
        type: "text",
        required: true,
        safetyType: "icd10",
      },
    ]);
    const after = fork([
      { key: "diagnostic", label: "Diagnostic", type: "text", required: true },
    ]);
    expect(isSafetyTypeCorrection(before, after)).toBe(false);
  });

  it("a relabel is not a correction", () => {
    const after = fork(
      PLATFORM.fields.map((f) =>
        f.key === "motiv" ? { ...f, label: "Alt text" } : f,
      ),
    );
    expect(isSafetyTypeCorrection(PLATFORM, after)).toBe(false);
  });

  it("a NEW upstream field is not, by itself, a correction", () => {
    const after = fork([
      ...PLATFORM.fields,
      {
        key: "alergii",
        label: "Alergii",
        type: "multiselect",
        required: false,
        safetyType: "allergy",
      },
    ]);
    // The field is new, so nothing on the practice's side was corrected — the
    // practice chooses whether to take it.
    expect(isSafetyTypeCorrection(PLATFORM, after)).toBe(false);
  });
});

describe("divergence — what the practice added", () => {
  it("separates added, removed and relabelled", () => {
    const current = fork([
      { ...PLATFORM.fields[0], label: "Motivul vizitei" },
      PLATFORM.fields[1],
      { key: "extra", label: "Extra", type: "text", required: false },
    ]);
    expect(describeDivergence(PLATFORM, current)).toEqual({
      added: ["extra"],
      removed: ["acord_date", "tratament"],
      relabelled: ["motiv"],
    });
    expect(addedFields(PLATFORM, current).map((f) => f.key)).toEqual(["extra"]);
  });
});
