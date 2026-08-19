import { describe, expect, it } from "vitest";

import { checkFieldAction } from "@/features/scribe/review-gate";

// The per-field action guards (FR-012 / FR-013), audit R-2.
//
// These rules previously lived in FOUR places — scribe/server/review.ts twice,
// ReviewView.tsx and FieldReview.tsx — each commenting that it mirrored the
// others, and two of them had already drifted into different wordings. They now
// come from one predicate, which makes it worth testing directly: every button
// that appears, and every server refusal, resolves through these branches.

const medication = { safetyType: "medication" as const };
const icd10 = { safetyType: "icd10" as const };
const plain = { safetyType: undefined };

const LINES = [{ drug: "Amoxicilină", dose: "500 mg" }];

describe("checkFieldAction — FR-012: medication is per-line, never bulk", () => {
  it("blocks a field-level confirm when lines exist", () => {
    const g = checkFieldAction(medication, LINES, "confirm");
    expect(g.blocked).toBe(true);
    expect(g.blocked && g.message).toContain("fiecare medicament");
  });

  it("blocks a field-level reject when lines exist", () => {
    // A field-level reject would discard every extracted drug at once while
    // leaving the per-line statuses untouched — a contradictory state.
    const g = checkFieldAction(medication, LINES, "reject");
    expect(g.blocked).toBe(true);
    expect(g.blocked && g.message).toContain("Respingeți fiecare");
  });

  it("allows the field action when there are no lines to confirm per-line", () => {
    // An empty medication field is not a bulk-confirm risk: there is nothing
    // to confirm individually, so refusing would strand the field unresolved
    // and block note confirmation entirely.
    expect(checkFieldAction(medication, [], "confirm").blocked).toBe(false);
    expect(checkFieldAction(medication, null, "confirm").blocked).toBe(false);
  });
});

describe("checkFieldAction — FR-013: an AI search term is not a diagnosis", () => {
  it("blocks confirming raw search terms", () => {
    const g = checkFieldAction(icd10, ["hipertensiune", "diabet"], "confirm");
    expect(g.blocked).toBe(true);
    expect(g.blocked && g.message).toContain("nomenclatorul ICD-10");
  });

  it("allows confirming once a nomenclature selection replaced them", () => {
    // Selections are objects with a code; strings are the AI's search terms.
    const picked = [{ code: "I10", name: "Hipertensiune esențială (primară)" }];
    expect(checkFieldAction(icd10, picked, "confirm").blocked).toBe(false);
  });

  it("does not block REJECTING raw terms", () => {
    // Rejecting the AI's guesses outright is exactly what a physician should
    // be able to do — only confirming them is unsafe.
    expect(checkFieldAction(icd10, ["hipertensiune"], "reject").blocked).toBe(false);
  });
});

describe("checkFieldAction — safety-typed fields never use the generic editor", () => {
  it("blocks editing icd10 and medication", () => {
    expect(checkFieldAction(icd10, null, "edit").blocked).toBe(true);
    expect(checkFieldAction(medication, null, "edit").blocked).toBe(true);
  });

  it("allows editing an ordinary field", () => {
    expect(checkFieldAction(plain, "orice text", "edit").blocked).toBe(false);
  });
});

describe("checkFieldAction — ordinary fields are unaffected", () => {
  it("permits every action on a field with no safety type", () => {
    for (const action of ["confirm", "reject", "edit"] as const) {
      expect(checkFieldAction(plain, "valoare", action).blocked).toBe(false);
      // Including one that merely LOOKS like medication lines — the rule keys
      // off the declared safety type, never off the value's shape.
      expect(checkFieldAction(plain, LINES, action).blocked).toBe(false);
    }
  });
});
