import { describe, expect, it } from "vitest";

import { numberWordsRo, speakableRo } from "../../src/lib/voice/speakable";

// TTS pre-processing: what the voice says for times and phone numbers. The
// screen text is untouched — these assert only the spoken form.

describe("numberWordsRo", () => {
  it("covers the clock range with feminine agreement", () => {
    expect(numberWordsRo(0)).toBe("zero");
    expect(numberWordsRo(2)).toBe("două");
    expect(numberWordsRo(12)).toBe("douăsprezece");
    expect(numberWordsRo(14)).toBe("paisprezece");
    expect(numberWordsRo(22)).toBe("douăzeci și două");
    expect(numberWordsRo(40)).toBe("patruzeci");
    expect(numberWordsRo(59)).toBe("cincizeci și nouă");
  });

  it("passes through anything outside 0..59 unchanged", () => {
    expect(numberWordsRo(60)).toBe("60");
    expect(numberWordsRo(-1)).toBe("-1");
  });
});

describe("speakableRo — clock times", () => {
  it("reads minutes as «și»", () => {
    expect(speakableRo("Primul interval liber este la 09:40.")).toBe(
      "Primul interval liber este la nouă și patruzeci.",
    );
  });

  it("reads a full hour as «ora …»", () => {
    expect(speakableRo("Programarea este la 14:00.")).toBe(
      "Programarea este la ora paisprezece.",
    );
  });

  it("reads a range as «de la … până la …»", () => {
    expect(speakableRo("Program: luni–vineri, 09:00–17:00.")).toBe(
      "Program: luni–vineri, de la ora nouă până la ora șaptesprezece.",
    );
  });

  it("leaves non-clock colon pairs alone", () => {
    // A score or a ratio must not become an hour.
    expect(speakableRo("Raport 30:70")).toBe("Raport 30:70");
  });
});

describe("speakableRo — phone numbers", () => {
  it("spells a 07xx number 4-3-3, the receptionist's grouping", () => {
    expect(speakableRo("Telefon: 0771 155 112.")).toBe(
      "Telefon: zero șapte șapte unu, unu cinci cinci, unu unu doi.",
    );
  });

  it("spells a +40 number as country code, then 3-3-3", () => {
    expect(speakableRo("Sunați la +40371000111.")).toBe(
      "Sunați la plus patru zero, trei șapte unu, zero zero zero, unu unu unu.",
    );
  });

  it("does not mistake years, prices or dates for phones", () => {
    expect(speakableRo("Pe 30 iulie 2026, consultația costă 250 RON.")).toBe(
      "Pe 30 iulie 2026, consultația costă 250 RON.",
    );
  });
});

describe("speakableRo — mixed content", () => {
  it("handles a realistic assistant answer", () => {
    const input =
      "Vasile Munteanu are programare joi la 08:30. Cabinetul: 0771 155 112, program 09:00–17:00.";
    const out = speakableRo(input);
    expect(out).toContain("opt și treizeci");
    expect(out).toContain("zero șapte șapte");
    expect(out).toContain("de la ora nouă până la ora șaptesprezece");
    expect(out).not.toMatch(/\d{2}:\d{2}/);
  });
});
