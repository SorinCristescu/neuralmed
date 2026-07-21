import { describe, expect, it } from "vitest";

import {
  canonicalFieldText,
  computeEditDistance,
  editDistanceBucket,
  levenshtein,
} from "@/lib/text/edit-distance";
import type { ExtractedField } from "@/lib/ai/extraction/extract";

// FR-014 edit-distance instrumentation (TASK-042).

describe("levenshtein", () => {
  it("is zero for equal strings and handles empties", () => {
    expect(levenshtein("", "")).toBe(0);
    expect(levenshtein("abc", "abc")).toBe(0);
    expect(levenshtein("", "abc")).toBe(3);
    expect(levenshtein("abc", "")).toBe(3);
  });

  it("counts single-edit operations", () => {
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("palpitații", "palpitații și dispnee")).toBe(11);
    expect(levenshtein("50 mg", "5 mg")).toBe(1);
  });

  it("is symmetric", () => {
    expect(levenshtein("cardiologie", "cardio")).toBe(
      levenshtein("cardio", "cardiologie"),
    );
  });
});

describe("canonicalFieldText", () => {
  it("renders each value shape to a stable string", () => {
    expect(canonicalFieldText(null)).toBe("");
    expect(canonicalFieldText("text")).toBe("text");
    expect(canonicalFieldText(true)).toBe("da");
    expect(canonicalFieldText(false)).toBe("nu");
    expect(canonicalFieldText([])).toBe("");
    expect(canonicalFieldText(["a", "b"])).toBe("a, b");
    expect(
      canonicalFieldText([{ code: "I48", name: "Fibrilație atrială" }]),
    ).toBe("I48 Fibrilație atrială");
    expect(
      canonicalFieldText([
        { drug: "Metoprolol", dose: "50 mg", frequency: "2x/zi", duration: null },
      ]),
    ).toBe("Metoprolol 50 mg 2x/zi");
  });
});

describe("computeEditDistance", () => {
  const field = (
    over: Partial<ExtractedField & { aiValue?: ExtractedField["value"] }>,
  ): ExtractedField & { aiValue?: ExtractedField["value"] } => ({
    value: null,
    confidence: 0.9,
    evidence: null,
    status: "confirmed",
    ...over,
  });

  it("is zero for a confirmed, unedited field", () => {
    const report = computeEditDistance(
      { motiv: field({ value: "palpitații", status: "confirmed" }) },
      ["motiv"],
    );
    expect(report.fields.motiv.distance).toBe(0);
    expect(report.aggregate.distance).toBe(0);
    expect(report.aggregate.aiLength).toBe("palpitații".length);
  });

  it("measures an edit against the FROZEN aiValue, not the current value", () => {
    const report = computeEditDistance(
      {
        motiv: field({
          value: "palpitații și dispnee",
          aiValue: "palpitații",
          status: "edited",
        }),
      },
      ["motiv"],
    );
    expect(report.fields.motiv.distance).toBe(11);
    expect(report.fields.motiv.aiLength).toBe("palpitații".length);
    expect(report.fields.motiv.finalLength).toBe("palpitații și dispnee".length);
  });

  it("counts a rejected field as fully removed", () => {
    const report = computeEditDistance(
      { obs: field({ value: "observație lungă", status: "rejected" }) },
      ["obs"],
    );
    expect(report.fields.obs.distance).toBe("observație lungă".length);
    expect(report.fields.obs.finalLength).toBe(0);
  });

  it("honors a finalText override (medication: rejected lines dropped)", () => {
    const report = computeEditDistance(
      {
        tratament: field({
          value: [
            { drug: "Metoprolol", dose: "50 mg", frequency: null, duration: null },
            { drug: "Apixaban", dose: "5 mg", frequency: null, duration: null },
          ],
          aiValue: [
            { drug: "Metoprolol", dose: "50 mg", frequency: null, duration: null },
            { drug: "Apixaban", dose: "5 mg", frequency: null, duration: null },
          ],
          status: "edited",
        }),
      },
      ["tratament"],
      { tratament: "Metoprolol 50 mg" }, // only the kept line
    );
    expect(report.fields.tratament.finalLength).toBe("Metoprolol 50 mg".length);
    expect(report.fields.tratament.distance).toBeGreaterThan(0);
  });

  it("aggregates across fields", () => {
    const report = computeEditDistance(
      {
        a: field({ value: "abc", aiValue: "abd", status: "edited" }),
        b: field({ value: "xy", status: "confirmed" }),
      },
      ["a", "b"],
    );
    expect(report.aggregate.distance).toBe(1);
    expect(report.aggregate.aiLength).toBe(5); // "abd"(3) + "xy"(2)
  });
});

// TASK-081: the PostHog magic-moment bucket.
describe("editDistanceBucket", () => {
  it("buckets unchanged / light / significant on the 30% threshold", () => {
    expect(editDistanceBucket({ distance: 0, aiLength: 100 })).toBe("unchanged");
    expect(editDistanceBucket({ distance: 30, aiLength: 100 })).toBe("light");
    expect(editDistanceBucket({ distance: 31, aiLength: 100 })).toBe("significant");
  });

  it("degenerate shapes are 'unknown' or 'significant', never a crash", () => {
    expect(editDistanceBucket(null)).toBe("unknown");
    expect(editDistanceBucket(undefined)).toBe("unknown");
    // Edits with zero AI text = everything was typed by hand.
    expect(editDistanceBucket({ distance: 5, aiLength: 0 })).toBe("significant");
  });
});
