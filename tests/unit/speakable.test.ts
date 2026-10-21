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
    // The year, the day and the price must survive untouched — that is what
    // this case guards. "RON" → "lei" is the currency rule added later (the
    // voice reads the code letter by letter); the phone guard is unaffected.
    // Day numbers before month names are now expanded (spec §11.3, masculine
    // forms) and "lei" takes the "de" agreement from 20 up (§11.2).
    expect(speakableRo("Pe 30 iulie 2026, consultația costă 250 RON.")).toBe(
      "Pe treizeci iulie 2026, consultația costă 250 de lei.",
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

describe("abbreviations and symbols a Romanian voice mangles", () => {
  it("expands minutes with the numeral agreement Romanian needs", () => {
    expect(speakableRo("Durează 30 min.")).toBe("Durează 30 de minute.");
    expect(speakableRo("Durează 20 min")).toBe("Durează 20 de minute");
    // Under 20 takes the bare noun — "3 de minute" is wrong Romanian.
    expect(speakableRo("Durează 3 min")).toBe("Durează 3 minute");
    expect(speakableRo("Control de 19min")).toBe("Control de 19 minute");
  });

  it("expands the abbreviations and symbols read letter by letter", () => {
    expect(speakableRo("aprox. 5 pacienți")).toBe("aproximativ 5 pacienți");
    expect(speakableRo("nr. 4")).toBe("numărul 4");
    expect(speakableRo("analize, rețete etc.")).toBe(
      "analize, rețete și așa mai departe",
    );
    expect(speakableRo("dr. Ionescu")).toBe("doctor Ionescu");
    expect(speakableRo("80%")).toBe("80 la sută");
    expect(speakableRo("Ana & Ion")).toBe("Ana și Ion");
    expect(speakableRo("250 RON")).toBe("250 de lei");
    expect(speakableRo("119 RON")).toBe("119 lei");
  });

  it("reads a bare numeric range as a range, not a subtraction", () => {
    expect(speakableRo("între 10-12 pacienți")).toBe("între 10 până la 12 pacienți");
  });

  it("leaves clock ranges to the clock rule (ordering regression)", () => {
    // The bare-range rule matches the "00–17" inside "09:00–17:00". If it ran
    // first it would produce "09:00 până la 17:00" and the clock-range rule
    // would no longer match, so the doctor would hear raw digits.
    expect(speakableRo("Program 09:00–17:00")).toBe(
      "Program de la ora nouă până la ora șaptesprezece",
    );
  });

  it("does not disturb phone numbers", () => {
    expect(speakableRo("+40771155112")).toContain("plus patru zero");
  });
});

// Spec §11.2–§11.5 additions (reception-flow audit): dates, street
// abbreviations, email dictation, schedule shorthand, currency agreement.
describe("speakableRo — spec §11 extensions", () => {
  it("expands numeric d.m.yyyy dates with masculine day words", () => {
    expect(speakableRo("Vă așteptăm pe 26.08.2026 la control.")).toBe(
      "Vă așteptăm pe douăzeci și șase august 2026 la control.",
    );
  });

  it('says "întâi" for the 1st and masculine words before month names', () => {
    expect(speakableRo("pe 1 august")).toBe("pe întâi august");
    expect(speakableRo("pe 2 mai")).toBe("pe doi mai");
    expect(speakableRo("pe 12 martie")).toBe("pe doisprezece martie");
    expect(speakableRo("pe 21 iunie")).toBe("pe douăzeci și unu iunie");
  });

  it("leaves numeric d.m without a year alone (decimals)", () => {
    // The point is the DATE rule: "2.5" must not become "doi mai". The unit
    // beside it is expanded by the units rule, which is a separate concern.
    expect(speakableRo("doza este 2.5 unități")).toBe("doza este 2.5 unități");
  });

  it("expands street abbreviations", () => {
    expect(speakableRo("Str. Florilor nr. 15, et. 2, ap. 7")).toBe(
      "strada Florilor numărul 15, etajul 2, apartamentul 7",
    );
    expect(speakableRo("Bd. Unirii 10")).toBe("bulevardul Unirii 10");
    expect(speakableRo("B-dul Carol 3")).toBe("bulevardul Carol 3");
  });

  it('dictates emails with punct/"a rond"/liniuță', () => {
    // "a rond", not "la": mid-sentence "ion la gmail" reads as running text
    // rather than as an address.
    expect(speakableRo("ion.popescu@gmail.com")).toBe(
      "ion punct popescu a rond gmail punct com",
    );
    expect(speakableRo("ana-maria@yahoo.ro")).toBe(
      "ana liniuță maria a rond yahoo punct ro",
    );
  });

  it('expands "L–V" schedule shorthand', () => {
    expect(speakableRo("Program L–V")).toBe("Program de luni până vineri");
  });

  it('applies the "de" agreement to lei, including the 01–19 exception', () => {
    expect(speakableRo("costă 20 lei")).toBe("costă 20 de lei");
    expect(speakableRo("costă 19 lei")).toBe("costă 19 lei");
    expect(speakableRo("costă 119 lei")).toBe("costă 119 lei");
    expect(speakableRo("costă 120 lei")).toBe("costă 120 de lei");
  });
});

// The assistant's answer is both displayed AND spoken. The prompt forbids
// markdown, but the prompt is a request — this is the boundary that decides
// what the physician actually hears.
describe("speakableRo — markdown never reaches the voice", () => {
  it("drops emphasis, headings and code ticks but keeps the words", () => {
    expect(speakableRo("**Ion Popescu** are o programare")).toBe(
      "Ion Popescu are o programare",
    );
    expect(speakableRo("## Programări\nMaria vine azi")).toBe(
      "Programări\nMaria vine azi",
    );
    expect(speakableRo("valoarea `crescută` azi")).toBe("valoarea crescută azi");
  });

  it("drops list markers that would be read as punctuation", () => {
    // "- Ion" is spoken "minus Ion"; "1. Ion" becomes "unu punct Ion".
    expect(speakableRo("- Ion Popescu\n- Maria Ionescu")).toBe(
      "Ion Popescu\nMaria Ionescu",
    );
    expect(speakableRo("1. Ion Popescu\n2. Maria Ionescu")).toBe(
      "Ion Popescu\nMaria Ionescu",
    );
  });

  it("keeps a link's label and drops its unreadable URL", () => {
    expect(speakableRo("vedeți [fișa pacientului](https://x.test/a/b)")).toBe(
      "vedeți fișa pacientului",
    );
  });

  it("turns a table row into a spoken sequence", () => {
    expect(speakableRo("| Ion | 09:00 |")).toBe("Ion, ora nouă");
  });

  it("leaves ordinary hyphenated words and asterisk-free prose alone", () => {
    expect(speakableRo("ana-maria vine azi")).toBe("ana-maria vine azi");
  });
});

// Lab values are read aloud by the physician assistant: listPatientLabResults
// hands the model the unit VERBATIM and the prompt tells it not to normalize,
// so this table is the only thing between a lab report and the doctor's ear.
// Units are free text transcribed off the bulletin (lab-extraction rule 2),
// so these cases are real strings Romanian laboratories print.
describe("speakableRo — lab units", () => {
  const spoken = (s: string) => speakableRo(s);

  it("expands mass concentrations", () => {
    expect(spoken("13,5 g/dL")).toBe("13,5 grame pe decilitru");
    expect(spoken("95 mg/dL")).toBe("95 miligrame pe decilitru");
    expect(spoken("28 ng/mL")).toBe("28 nanograme pe mililitru");
    expect(spoken("350 pg/ml")).toBe("350 picograme pe mililitru");
  });

  it("keeps the micro prefix instead of stranding it", () => {
    // µ is not a letter, so a bare "g/L" rule happily matches INSIDE "µg/L"
    // and leaves the prefix behind as a spoken "µ". The guard prevents it.
    expect(spoken("45 µg/L")).toBe("45 micrograme pe litru");
    expect(spoken("12 µg/dL")).toBe("12 micrograme pe decilitru");
    // Greek mu, ASCII "u" and "mc" all show up depending on font and OCR.
    expect(spoken("45 μg/L")).toBe("45 micrograme pe litru");
    expect(spoken("45 ug/L")).toBe("45 micrograme pe litru");
    expect(spoken("45 mcg")).toBe("45 micrograme");
  });

  it("expands amount-of-substance and activity units", () => {
    expect(spoken("140 mmol/L")).toBe("140 milimoli pe litru");
    expect(spoken("300 nmol/L")).toBe("300 nanomoli pe litru");
    expect(spoken("22 U/L")).toBe("22 unități pe litru");
    expect(spoken("60 UI/L")).toBe("60 unități internaționale pe litru");
    expect(spoken("2,1 mUI/L")).toBe("2,1 miliunități internaționale pe litru");
    expect(spoken("8 µUI/mL")).toBe(
      "8 microunități internaționale pe mililitru",
    );
  });

  it("expands hemogram counts written in scientific notation", () => {
    expect(spoken("7,2 x10^3/µL")).toBe("7,2 mii pe microlitru");
    expect(spoken("250 10^9/L")).toBe("250 miliarde pe litru");
    expect(spoken("4,5 mil/mm³")).toBe("4,5 milioane pe milimetru cub");
    expect(spoken("88 fL")).toBe("88 femtolitri");
  });

  it("expands rates, pressures and body measures", () => {
    // VSH is on every Romanian hemogram and is the one that reads worst.
    expect(spoken("12 mm/h")).toBe("12 milimetri pe oră");
    expect(spoken("88 ml/min")).toBe("88 mililitri pe minut");
    expect(spoken("92 ml/min/1.73m²")).toBe(
      "92 mililitri pe minut pe un virgulă șaptezeci și trei metri pătrați",
    );
    expect(spoken("120 mmHg")).toBe("120 milimetri coloană de mercur");
    expect(spoken("24 kg/m2")).toBe("24 kilograme pe metru pătrat");
    expect(spoken("36,6 °C")).toBe("36,6 grade Celsius");
  });

  it("reads pH the Romanian way", () => {
    // Spelled out, a Romanian voice says "pe hache"; „pe ha" is how it is
    // actually pronounced.
    expect(spoken("pH 7,4")).toBe("pe ha 7,4");
  });

  it("speaks the comparison symbols labs print next to a value", () => {
    expect(spoken("PSA <0,5 ng/ml")).toBe(
      "PSA mai mic decât 0,5 nanograme pe mililitru",
    );
    expect(spoken("≥ 10 mg/l")).toBe("mai mare sau egal cu 10 miligrame pe litru");
    expect(spoken("12 ± 2 mg/l")).toBe("12 plus minus 2 miligrame pe litru");
  });

  it("leaves a comparison sign that is not next to a number alone", () => {
    // Only digits make it a comparison; otherwise it is punctuation.
    expect(spoken("valoare < normalul")).toBe("valoare < normalul");
  });

  it("does not fire inside ordinary words", () => {
    expect(spoken("programare la mgm")).toBe("programare la mgm");
    expect(spoken("mln de lei")).toBe("mln de lei");
  });

  it("matches the compound unit before the bare one", () => {
    expect(spoken("5 mg/l")).not.toContain("/");
  });

  it("leaves an unrecognised unit untouched rather than guessing", () => {
    // 60 chars of free text can arrive here; silence beats a wrong word.
    expect(spoken("42 zorg/qux")).toContain("zorg/qux");
  });
});

describe("speakableRo — no doubled «ora»", () => {
  it("a time already introduced by «ora» is not given a second one", () => {
    expect(speakableRo("la ora 10:00")).toBe("la ora zece");
    expect(speakableRo("Ora 10:00 este liberă.")).toBe("Ora zece este liberă.");
    expect(speakableRo("la ora 10:30")).toBe("la ora zece și treizeci");
  });
  it("a bare time on the hour still gets its «ora»", () => {
    expect(speakableRo("joi la 10:00")).toBe("joi la ora zece");
  });
});
