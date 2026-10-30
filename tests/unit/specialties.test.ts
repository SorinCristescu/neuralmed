import { describe, expect, it } from "vitest";

import { PRIORITY_SPECIALTIES } from "@/features/forms/starters/specialties";
import { normalizeSpecialty, SPECIALTIES } from "@/features/onboarding/specialties";
import { SPECIALTY_SEED } from "../../db/seeds/specialty-ro";

// #168: one spelling per specialty. The list a cabinet picks from uses the
// catalogue codes, so the specialty templates (and appliesTo) match.

const CATALOGUE = new Set(SPECIALTY_SEED.map((s) => s.code));
const PICKABLE = new Set<string>(SPECIALTIES.map((s) => s.value));

describe("the specialty list", () => {
  it("uses only catalogue codes (besides „Altă specialitate”)", () => {
    const unknown = SPECIALTIES.map((s) => s.value).filter((v) => v !== "alta" && !CATALOGUE.has(v));
    expect(unknown).toEqual([]);
  });

  it("offers every specialty that has a template", () => {
    expect(PRIORITY_SPECIALTIES.filter((code) => !PICKABLE.has(code))).toEqual([]);
  });
});

describe("normalizeSpecialty", () => {
  it.each([
    ["medicina_de_familie", "medicina_familie"],
    ["medicină de familie", "medicina_familie"],
    ["Medicină de familie", "medicina_familie"],
    ["dermatologie", "dermatovenerologie"],
    ["diabet_si_nutritie", "diabet"],
    ["ortopedie", "ortopedie_traumatologie"],
    ["Cardiologie", "cardiologie"],
    ["cardiologie", "cardiologie"],
  ])("%s → %s", (raw, code) => {
    expect(normalizeSpecialty(raw)).toBe(code);
  });

  it("leaves an unknown value and an empty one alone", () => {
    expect(normalizeSpecialty("acupunctură")).toBe("acupunctură");
    expect(normalizeSpecialty(null)).toBeNull();
    expect(normalizeSpecialty("  ")).toBeNull();
  });
});
