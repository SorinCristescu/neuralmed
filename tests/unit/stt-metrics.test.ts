import { describe, expect, it } from "vitest";

import { stripDiacritics, termRecall, tokenize, wer } from "../../scripts/stt-metrics";

describe("tokenize", () => {
  it("lowercases and splits on non-letters, keeping diacritics by default", () => {
    expect(tokenize("Fibrilație atrială, TA 140/90.", false)).toEqual([
      "fibrilație",
      "atrială",
      "ta",
      "140",
      "90",
    ]);
  });

  it("folds diacritics when asked", () => {
    expect(tokenize("Fibrilație", true)).toEqual(["fibrilatie"]);
  });
});

describe("wer", () => {
  it("is 0 for identical token streams", () => {
    expect(wer(["a", "b", "c"], ["a", "b", "c"])).toBe(0);
  });

  it("counts substitutions, insertions and deletions", () => {
    // 1 substitution over 4 reference words
    expect(wer(["ia", "metoprolol", "50", "mg"], ["ia", "metopronol", "50", "mg"])).toBe(0.25);
    // 1 deletion
    expect(wer(["a", "b", "c", "d"], ["a", "c", "d"])).toBe(0.25);
    // 1 insertion
    expect(wer(["a", "b"], ["a", "x", "b"])).toBe(0.5);
  });

  it("handles empty hypothesis (100% error) and empty reference (0)", () => {
    expect(wer(["a", "b"], [])).toBe(1);
    expect(wer([], ["a"])).toBe(0);
  });
});

describe("termRecall", () => {
  const vocab = ["fibrilație atrială", "metoprolol", "puls"];

  it("only scores vocab terms present in the reference", () => {
    const r = termRecall("pacient cu fibrilație atrială", "fibrilatie atriala", vocab);
    expect(r.total).toBe(1);
    expect(r.hit).toBe(1);
    expect(r.missed).toEqual([]);
  });

  it("is diacritic-insensitive in both directions", () => {
    const r = termRecall("fibrilatie atriala sub metoprolol", "Fibrilație atrială sub Metoprolol", vocab);
    expect(r.hit).toBe(2);
  });

  it("does not count substring false positives", () => {
    // "puls" appears only inside "pulsatil" — must NOT count as a hit
    const r = termRecall("puls filiform prezent", "caracter pulsatil prezent", vocab);
    expect(r.total).toBe(1);
    expect(r.hit).toBe(0);
    expect(r.missed).toEqual(["puls"]);
  });

  it("reports missed terms", () => {
    const r = termRecall("ia metoprolol zilnic", "ia metopronol zilnic", vocab);
    expect(r.missed).toEqual(["metoprolol"]);
  });
});

describe("stripDiacritics", () => {
  it("removes Romanian diacritics", () => {
    expect(stripDiacritics("șțăîâȘȚĂÎÂ")).toBe("staiaSTAIA");
  });
});
