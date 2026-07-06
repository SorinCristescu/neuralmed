import { describe, expect, it } from "vitest";

import {
  findCnpSpans,
  findPhoneSpans,
  findRegexSpans,
} from "../../src/lib/ai/redaction/regex";
import {
  applyRedactions,
  codePointSpanToUtf16,
  mergeSpans,
  type RedactionSpan,
} from "../../src/lib/ai/redaction/spans";

const spanText = (text: string, s: RedactionSpan) => text.slice(s.start, s.end);

describe("findCnpSpans", () => {
  it("catches a valid CNP wherever it appears", () => {
    const text = "CNP-ul pacientului este 1960315030019, notat la internare.";
    const spans = findCnpSpans(text);
    expect(spans).toHaveLength(1);
    expect(spanText(text, spans[0])).toBe("1960315030019");
    expect(spans[0].kind).toBe("cnp");
  });

  it("catches a CNP dictated with separators (STT output)", () => {
    const text = "cnp 1 960 315 030 019 confirmat";
    const spans = findCnpSpans(text);
    expect(spans).toHaveLength(1);
    expect(spanText(text, spans[0])).toBe("1 960 315 030 019");
  });

  it("leaves 13-digit runs with a bad checksum alone (lab/reg numbers)", () => {
    expect(findCnpSpans("proba 1960315030018 din laborator")).toHaveLength(0);
  });

  it("ignores shorter and longer digit runs", () => {
    expect(findCnpSpans("TA 140 cu 90, colesterol 210")).toHaveLength(0);
    expect(findCnpSpans("cod 12345678901234 (14 cifre)")).toHaveLength(0);
  });

  it("catches a CNP glued to an adjacent number (STT run-on)", () => {
    // "…019 45" forms one 15-digit run — the window scan must still find
    // the 13-digit CNP inside it.
    const text = "CNP 1960315030019 45 de ani";
    const spans = findCnpSpans(text);
    expect(spans).toHaveLength(1);
    expect(spanText(text, spans[0])).toBe("1960315030019");
  });
});

describe("findPhoneSpans", () => {
  const CASES: [string, string][] = [
    ["sunați la +40 722 123 456 pentru programare", "+40 722 123 456"],
    ["telefon 0722.123.456 al pacientei", "0722.123.456"],
    ["contact 0040722123456 international", "0040722123456"],
    ["fix 021 314 15 92 acasă", "021 314 15 92"],
    ["cluj 0364-123-456 birou", "0364-123-456"],
  ];

  for (const [text, expected] of CASES) {
    it(`catches "${expected}"`, () => {
      const spans = findPhoneSpans(text);
      expect(spans).toHaveLength(1);
      expect(spanText(text, spans[0])).toBe(expected);
      expect(spans[0].kind).toBe("phone");
    });
  }

  it("does not flag clinical numbers", () => {
    for (const text of [
      "TA 140/90 mmHg",
      "metoprolol 50 mg de 2 ori pe zi",
      "programat în 2026 luna a 7-a",
      "glicemie 105, colesterol 210",
    ]) {
      expect(findPhoneSpans(text)).toHaveLength(0);
    }
  });

  it("catches a phone glued to an adjacent number (STT run-on)", () => {
    const text = "tel 0722 123 456 2 comprimate";
    const spans = findPhoneSpans(text);
    expect(spans).toHaveLength(1);
    expect(spanText(text, spans[0])).toBe("0722 123 456");
  });

  it("catches parenthesized phones", () => {
    const text = "birou (0722) 123 456 interior 5";
    const spans = findPhoneSpans(text);
    expect(spanText(text, spans[0])).toBe("0722) 123 456");
  });

  it("catches two phones bridged by a single space", () => {
    const text = "0722123456 0213141592";
    const spans = findPhoneSpans(text);
    expect(spans).toHaveLength(2);
    expect(spanText(text, spans[0])).toBe("0722123456");
    expect(spanText(text, spans[1])).toBe("0213141592");
  });
});

describe("codePointSpanToUtf16", () => {
  it("is identity for BMP-only text (Romanian diacritics included)", () => {
    const text = "Ș ț ă î â — Ion Popescu";
    expect(codePointSpanToUtf16(text, { start: 12, end: 23 })).toEqual({
      start: 12,
      end: 23,
    });
  });

  it("shifts offsets after astral characters (emoji)", () => {
    // "📞" is 1 code point but 2 UTF-16 units — spaCy would report the name
    // at code points 5..16; JS needs 6..17.
    const text = "tel📞 Ion Popescu.";
    const converted = codePointSpanToUtf16(text, { start: 5, end: 16 });
    expect(converted).toEqual({ start: 6, end: 17 });
    expect(text.slice(converted!.start, converted!.end)).toBe("Ion Popescu");
  });

  it("returns null for out-of-range spans", () => {
    expect(codePointSpanToUtf16("scurt", { start: 3, end: 99 })).toBeNull();
  });
});

describe("mergeSpans", () => {
  it("unions overlaps, earlier span's kind wins", () => {
    const merged = mergeSpans([
      { start: 5, end: 18, kind: "cnp" },
      { start: 0, end: 10, kind: "person" },
    ]);
    expect(merged).toEqual([{ start: 0, end: 18, kind: "person" }]);
  });

  it("keeps disjoint spans sorted and intact", () => {
    const merged = mergeSpans([
      { start: 20, end: 25, kind: "phone" },
      { start: 0, end: 4, kind: "person" },
    ]);
    expect(merged.map((s) => s.start)).toEqual([0, 20]);
  });
});

describe("applyRedactions", () => {
  it("replaces spans with typed numbered placeholders and builds the map", () => {
    const text = "Ion Popescu, CNP 1960315030019, tel 0722 123 456.";
    const spans: RedactionSpan[] = [
      { start: 0, end: 11, kind: "person" },
      ...findRegexSpans(text),
    ];
    const { redactedText, map } = applyRedactions(text, spans);

    expect(redactedText).toBe("[NUME_1], CNP [CNP_1], tel [TELEFON_1].");
    expect(map).toEqual([
      { placeholder: "[NUME_1]", original: "Ion Popescu", kind: "person" },
      { placeholder: "[CNP_1]", original: "1960315030019", kind: "cnp" },
      { placeholder: "[TELEFON_1]", original: "0722 123 456", kind: "phone" },
    ]);
  });

  it("reuses one placeholder for repeated identical values (referential coherence)", () => {
    const text = "Sunați 0722123456 sau reveniți la 0722123456 după ora 14.";
    const { redactedText, map } = applyRedactions(text, findPhoneSpans(text));
    expect(redactedText).toBe(
      "Sunați [TELEFON_1] sau reveniți la [TELEFON_1] după ora 14.",
    );
    expect(map).toHaveLength(1);
  });

  it("numbers distinct values of the same kind separately", () => {
    const text = "acasă 0722123456, serviciu 0213141592";
    const { map } = applyRedactions(text, findPhoneSpans(text));
    expect(map.map((m) => m.placeholder)).toEqual(["[TELEFON_1]", "[TELEFON_2]"]);
  });

  it("the map is reversible — substituting back reconstructs the original", () => {
    const text =
      "Maria Ionescu (CNP 2960315030011... invalid) tel +40 722 123 456 și 021 314 15 92.";
    const spans: RedactionSpan[] = [
      { start: 0, end: 13, kind: "person" },
      ...findRegexSpans(text),
    ];
    const { redactedText, map } = applyRedactions(text, spans);
    let restored = redactedText;
    for (const entry of map) {
      restored = restored.replaceAll(entry.placeholder, entry.original);
    }
    expect(restored).toBe(text);
  });

  it("handles empty span lists as a no-op", () => {
    const { redactedText, map } = applyRedactions("text curat", []);
    expect(redactedText).toBe("text curat");
    expect(map).toEqual([]);
  });
});
