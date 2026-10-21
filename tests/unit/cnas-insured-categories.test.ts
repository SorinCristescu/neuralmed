import { describe, expect, it } from "vitest";

import {
  INSURED_CATEGORIES,
  insuredCategoryLabel,
  insuredCategoryOptions,
} from "@/features/forms/cnas-insured-categories";

// The CNAS insured categories in force (SIUI nomenclature of 2026-10-01).

describe("CNAS insured categories", () => {
  it("has the 80 categories in force, each code once", () => {
    expect(INSURED_CATEGORIES).toHaveLength(80);
    expect(new Set(INSURED_CATEGORIES.map((c) => c.code)).size).toBe(80);
  });

  it("keeps the common ones and drops the expired ones", () => {
    const codes = new Set(INSURED_CATEGORIES.map((c) => c.code));
    for (const c of ["3", "314", "315", "1", "7", "22", "8", "6", "16"]) expect(codes.has(c)).toBe(true);
    // coasigurat (ended 2025-08-31), old pensioner codes, the old PNS code, Ukraine
    for (const c of ["9", "4", "5", "13.1", "214", "307", "23", "425", "426"]) expect(codes.has(c)).toBe(false);
  });

  it("lists salaried and pensioners first", () => {
    expect(INSURED_CATEGORIES[0]).toMatchObject({ code: "3", group: "Salariați" });
    expect(INSURED_CATEGORIES.findIndex((c) => c.state === "PENS")).toBeLessThan(10);
  });

  it("offers «Grup: etichetă» with the CNAS code as value", () => {
    const opts = insuredCategoryOptions();
    expect(opts[0]).toEqual({ value: "3", label: "Salariați: venituri din salarii" });
    expect(insuredCategoryLabel("22")).toBe("Gravide și lăuze: femeie însărcinată sau lăuză");
    // Values recorded before the nomenclature (demo data «salariat») still show.
    expect(insuredCategoryLabel("salariat")).toBe("salariat");
  });
});
