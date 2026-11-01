import { describe, expect, it } from "vitest";

import { normalizeDrugName, sameMedication } from "@/features/medicines/medication-match";

// 7.13 (#179): when two medication lines are "the same drug". Deliberately
// strict: a false match drops a drug from the note or the record, a missed
// match only leaves a duplicate the physician rejects.

describe("normalizeDrugName", () => {
  it("ignores case, diacritics, punctuation and spacing", () => {
    expect(normalizeDrugName("  Algocalmin,  500 MG ")).toBe("algocalmin 500 mg");
    expect(normalizeDrugName("Nurofen Răceală și Gripă")).toBe("nurofen raceala si gripa");
  });
});

describe("sameMedication", () => {
  it("matches on the CIM code when both lines carry one", () => {
    expect(sameMedication({ drug: "Concor 5 mg", cimCode: "W1" }, { drug: "CONCOR 5MG", cimCode: "W1" })).toBe(true);
    expect(sameMedication({ drug: "Concor", cimCode: "W1" }, { drug: "Concor", cimCode: "W2" })).toBe(false);
  });

  it("otherwise matches only the same normalized name", () => {
    expect(sameMedication({ drug: "Concor 5 mg" }, { drug: "concor 5 MG", cimCode: "W1" })).toBe(true);
    expect(sameMedication({ drug: "Concor" }, { drug: "Concor 5 mg" })).toBe(false);
  });
});
