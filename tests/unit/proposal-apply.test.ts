import { describe, expect, it } from "vitest";

import { proposalChanges } from "@/features/patients/proposal-apply";

// Accepting a patient's proposed identity / insurance change writes these
// values (Pas 4): only what the record allows, all or nothing.

describe("proposalChanges", () => {
  it("takes the questionnaire's identity, family doctor and insurance", () => {
    const c = proposalChanges({
      source: "intake",
      sex: "F",
      citizenship: "Română",
      idDocType: "CI",
      idDocNumber: " CJ 123456 ",
      addressLine: "Str. Exemplu 1",
      addressCity: "Cluj-Napoca",
      addressCounty: "Cluj",
      familyDoctor: "Dr. Pop",
      insurance: { insured: "da", houseCode: "CJ", category: "3", validFrom: "2026-01-01", validTo: "2026-12-31" },
    });
    expect(c.problems).toEqual([]);
    expect(c.identity).toEqual({
      sex: "F",
      citizenship: "Română",
      idDocType: "CI",
      idDocNumber: "CJ 123456",
      addressLine: "Str. Exemplu 1",
      addressCity: "Cluj-Napoca",
      addressCounty: "Cluj",
    });
    expect(c.familyDoctor).toBe("Dr. Pop");
    expect(c.insurance).toEqual({ insured: true, houseCode: "CJ", category: "3", validFrom: "2026-01-01", validTo: "2026-12-31" });
  });

  it("puts the older single address on the street line", () => {
    expect(proposalChanges({ address: "Str. Veche 2, Iași" }).identity.addressLine).toBe("Str. Veche 2, Iași");
  });

  it("refuses values the record does not allow", () => {
    const c = proposalChanges({
      sex: "X",
      idDocType: "permis",
      insurance: { insured: "poate", validTo: "31.12.2026" },
    });
    expect(c.problems).toEqual([
      "Sex: valoare necunoscută.",
      "Tip act: valoare necunoscută.",
      "Asigurat: răspuns necunoscut.",
      "Asigurat până la: dată invalidă.",
    ]);
  });

  it("refuses a validity that ends before it starts", () => {
    expect(proposalChanges({ insurance: { validFrom: "2026-12-31", validTo: "2026-01-01" } }).problems).toContain(
      "Valabilitatea asigurării se termină înainte să înceapă.",
    );
  });

  it("an «nu» to insured is applied as not insured", () => {
    expect(proposalChanges({ insurance: { insured: "nu" } }).insurance).toEqual({ insured: false });
  });
});
