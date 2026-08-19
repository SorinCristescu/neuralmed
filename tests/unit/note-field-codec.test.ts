import { describe, expect, it } from "vitest";

import { decodeValue, encodeValue } from "@/features/scribe/server/note-fields";

// The value codec for the W4 row model (migration 0062).
//
// ⚠️ WHY THIS FILE IS THE MOST IMPORTANT TEST IN W4. Moving note values from
// one jsonb blob to typed columns means every value now passes through a
// codec. A codec that turns 0 into null, or `false` into "not answered",
// corrupts a clinical record in a way NOTHING surfaces — no error, no failed
// insert, just a vital sign that reads blank a year later.
//
// The empty database makes this worse, not better: there is no existing data
// whose corruption would be noticed. These assertions are the only thing
// standing there.

const roundTrip = (value: unknown, fieldType = "text") =>
  decodeValue(encodeValue(value as never, fieldType));

describe("note-field codec — falsy values survive", () => {
  it("keeps \"0\" as \"0\", not null", () => {
    // A blood pressure, a pain score, a count. `if (value)` would eat it.
    expect(roundTrip("0", "number")).toBe("0");
    expect(encodeValue("0" as never, "number").valueNum).toBe(0);
  });

  it("keeps false as false, not null and not empty string", () => {
    // "Does the patient smoke? No" is an answer, not an absence of one.
    expect(roundTrip(false, "checkbox")).toBe(false);
    expect(roundTrip(true, "checkbox")).toBe(true);
  });

  it("keeps the empty string distinct from null", () => {
    expect(roundTrip("", "text")).toBe("");
    expect(roundTrip(null, "text")).toBeNull();
  });

  it("keeps null as null — 'not answered' is a real state", () => {
    const cols = encodeValue(null as never, "text");
    expect(cols.valueText).toBeNull();
    expect(cols.valueNum).toBeNull();
    expect(cols.valueDate).toBeNull();
    expect(cols.valueJson).toBeNull();
    expect(decodeValue(cols)).toBeNull();
  });
});

describe("note-field codec — each type lands in the right column", () => {
  it("routes a date field to value_date so it can be ordered and compared", () => {
    const cols = encodeValue("2026-07-31" as never, "date");
    expect(cols.valueDate).toBe("2026-07-31");
    expect(cols.valueText).toBeNull();
    expect(roundTrip("2026-07-31", "date")).toBe("2026-07-31");
  });

  it("does NOT route a date-looking string in a text field to value_date", () => {
    // Only a declared date field gets date semantics — otherwise a free-text
    // answer that happens to read like a date silently changes column.
    const cols = encodeValue("2026-07-31" as never, "text");
    expect(cols.valueText).toBe("2026-07-31");
    expect(cols.valueDate).toBeNull();
  });

  // ⚠️ NUMBERS ARE STRINGS in this system, deliberately (values.ts:13-15:
  // "kept as string so units/precision survive round-trips"). value_text is
  // authoritative; value_num is DERIVED, populated only so a vitals trend is a
  // query. These tests pin that asymmetry, because a codec that "helpfully"
  // returned the parsed number would silently rewrite what a physician typed.
  it("keeps the typed string authoritative and derives value_num beside it", () => {
    const cols = encodeValue("36.6" as never, "number");
    expect(cols.valueText).toBe("36.6");
    expect(cols.valueNum).toBe(36.6);
    expect(decodeValue(cols)).toBe("36.6");
  });

  it("preserves the Romanian decimal comma exactly as typed", () => {
    const cols = encodeValue("36,6" as never, "number");
    expect(cols.valueText, "what the physician typed must come back").toBe("36,6");
    expect(cols.valueNum, "…while still being queryable as a number").toBe(36.6);
    expect(decodeValue(cols)).toBe("36,6");
  });

  it("preserves a trailing zero that a numeric round-trip would eat", () => {
    expect(roundTrip("120.0", "number")).toBe("120.0");
  });

  it("leaves value_num null when the text is not parseable", () => {
    // The record still holds the text; only the query aid is absent.
    const cols = encodeValue("aprox. 120" as never, "number");
    expect(cols.valueText).toBe("aprox. 120");
    expect(cols.valueNum).toBeNull();
    const blank = encodeValue("" as never, "number");
    expect(blank.valueNum).toBeNull();
  });
});

describe("note-field codec — composite clinical values survive intact", () => {
  it("round-trips medication lines with every field", () => {
    const lines = [
      { drug: "Amoxicilină", dose: "500 mg", frequency: "3x/zi", duration: "7 zile" },
      { drug: "Paracetamol", dose: "1 g", frequency: "la nevoie", duration: "" },
    ];
    expect(roundTrip(lines, "textarea")).toEqual(lines);
  });

  it("round-trips ICD-10 selections", () => {
    const picks = [{ code: "I10", name: "Hipertensiune esențială (primară)" }];
    expect(roundTrip(picks, "text")).toEqual(picks);
  });

  it("round-trips a multiselect string array, including the empty one", () => {
    expect(roundTrip(["a", "b"], "multiselect")).toEqual(["a", "b"]);
    // An empty array means "asked, none selected" — different from null.
    expect(roundTrip([], "multiselect")).toEqual([]);
  });

  it("preserves Romanian diacritics through the codec", () => {
    const s = "Pacientă cu hipertensiune arterială și fibrilație atrială";
    expect(roundTrip(s, "textarea")).toBe(s);
  });
});
