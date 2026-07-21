import { describe, expect, it } from "vitest";

import {
  EMERGENCY_RESPONSE_RO,
  normalizeForTriage,
  triageMessage,
  triageSettingsFrom,
} from "@/features/reception/triage";

// TASK-050 verify: phrase fixtures incl. diacritics-less spellings (FR-017).

const URGENT_FIXTURES = [
  // with diacritics
  "Am o durere în piept de azi dimineață",
  "Mă sufoc și nu pot să respir",
  "Soțul meu și-a pierdut cunoștința",
  "Cred că are o reacție alergică severă",
  // diacritics-less (how most people actually type on WhatsApp)
  "am durere in piept si ma ia cu ameteala",
  "nu pot respira bine deloc",
  "bunica a lesinat acum 10 minute",
  "vomita sange de aseara",
  "cred ca e infarct",
  "sotia mea are convulsii",
  // shouting / punctuation
  "DURERE IN PIEPT!!!",
  "nu...pot...respira",
  // cedilla variants (U+015F ş / U+0163 ţ instead of comma-below)
  "mă sufoc şi am dureri în piept",
];

const NON_URGENT_FIXTURES = [
  "Bună ziua, aș dori o programare la cardiologie",
  "vreau urgent o programare pentru saptamana viitoare", // "urgent" alone ≠ emergency
  "am o durere de cap de cateva zile", // headache is not on the seed list
  "cat costa o consultatie?",
  "as vrea sa reprogramez vizita de maine",
  "fiul meu avocat va suna pentru detalii", // "avc" must not fire inside "avocat"
  "am piept... adica pieptene, scuze", // "piept" alone is not a keyword
  "",
];

describe("triageMessage — seeded RO keywords", () => {
  for (const fixture of URGENT_FIXTURES) {
    it(`flags: ${JSON.stringify(fixture)}`, () => {
      const result = triageMessage(fixture);
      expect(result.urgent).toBe(true);
    });
  }

  for (const fixture of NON_URGENT_FIXTURES) {
    it(`passes: ${JSON.stringify(fixture)}`, () => {
      expect(triageMessage(fixture).urgent).toBe(false);
    });
  }

  it("reports which keyword matched (for the staff alert / audit trail)", () => {
    const result = triageMessage("cred ca e infarct");
    expect(result).toEqual({ urgent: true, matched: "infarct" });
  });
});

describe("triageMessage — per-practice extensions", () => {
  it("matches an extension keyword, diacritics-insensitively", () => {
    expect(triageMessage("mi-a explodat tensiunea", []).urgent).toBe(false);
    const result = triageMessage("mi-a explodat tensiunea", [
      "explodat tensiunea",
    ]);
    expect(result).toEqual({ urgent: true, matched: "explodat tensiunea" });
    // extension stored WITH diacritics still matches a plain-typed message
    expect(
      triageMessage("ma doare umarul stang tare", ["umărul stâng"]).urgent,
    ).toBe(true);
  });

  it("ignores empty/whitespace extensions instead of matching everything", () => {
    expect(triageMessage("o programare, va rog", ["", "   ", "?!"]).urgent).toBe(
      false,
    );
  });
});

describe("normalizeForTriage", () => {
  it("folds diacritics (both comma-below and legacy cedilla forms)", () => {
    expect(normalizeForTriage("Șțăîâ şţ")).toBe(" staia st ");
  });

  it("collapses punctuation/whitespace to single spaces with padding", () => {
    expect(normalizeForTriage("nu... pot,respira!")).toBe(" nu pot respira ");
  });
});

describe("EMERGENCY_RESPONSE_RO", () => {
  it("directs to 112 and stays TwiML-safe (no & < >)", () => {
    expect(EMERGENCY_RESPONSE_RO).toContain("112");
    expect(EMERGENCY_RESPONSE_RO).not.toMatch(/[&<>]/);
  });
});

// TASK-083: per-practice removals of seeded defaults (typed-confirmation
// path). Removals disable exactly the named seed — nothing more.
describe("triageMessage with seeded removals", () => {
  it("a removed seeded keyword no longer fires", () => {
    // Baseline: with no removals the seed fires.
    expect(triageMessage("am o durere in piept")).toEqual(
      expect.objectContaining({ urgent: true }),
    );
    const result = triageMessage("am o durere in piept", [], [
      "durere in piept",
      "dureri in piept",
      "durerea in piept",
    ]);
    expect(result.urgent).toBe(false);
  });

  it("removal matches by NORMALIZED form — diacritics can't dodge it", () => {
    const result = triageMessage("am o durere în piept", [], ["durere în piept"]);
    expect(result.urgent).toBe(false);
  });

  it("other seeds and practice extensions still fire", () => {
    expect(
      triageMessage("cred ca fac infarct", [], ["durere in piept"]).urgent,
    ).toBe(true);
    expect(
      triageMessage("reactie alergica severa", ["reactie alergica severa"], [
        "durere in piept",
      ]).urgent,
    ).toBe(true);
  });
});

describe("triageSettingsFrom", () => {
  it("reads both lists defensively from unknown settings shapes", () => {
    expect(triageSettingsFrom(null)).toEqual({ extraKeywords: [], removedSeeded: [] });
    expect(
      triageSettingsFrom({ triageKeywords: ["a", 3], triageKeywordRemovals: "x" }),
    ).toEqual({ extraKeywords: ["a"], removedSeeded: [] });
  });
});
