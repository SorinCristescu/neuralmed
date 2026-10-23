import { describe, expect, it } from "vitest";

import { proposalChanges, proposalDiff, recordProblems, type IdentitySnapshot } from "@/features/patients/proposal-apply";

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

describe("proposalChanges: Datele de identitate întregi (spec #1, D12)", () => {
  it("applies the name, CNP, birth date, phone and email too", () => {
    const c = proposalChanges({
      firstName: " Ioana ",
      familyName: "Pop-Marin",
      cnp: "2900315123452",
      phone: "0723 456 789",
      email: " Ioana.Pop@Example.com ",
    });
    expect(c.problems).toEqual([]);
    expect(c.identity).toEqual({
      firstName: "Ioana",
      familyName: "Pop-Marin",
      cnp: "2900315123452",
      // The CNP says the birth date and the sex (D5).
      dateOfBirth: "1990-03-15",
      sex: "F",
      phone: "+40723456789",
      email: "ioana.pop@example.com",
    });
  });

  it("a stated birth date or sex is kept when no CNP comes", () => {
    expect(proposalChanges({ dateOfBirth: "2001-12-31", sex: "M" }).identity).toEqual({
      dateOfBirth: "2001-12-31",
      sex: "M",
    });
  });

  it("refuses an invalid CNP, phone, email or birth date, and a birth date the CNP contradicts", () => {
    expect(proposalChanges({ cnp: "1234567890123" }).problems).toEqual(["CNP: invalid."]);
    expect(proposalChanges({ phone: "12" }).problems).toEqual(["Telefon: număr invalid."]);
    expect(proposalChanges({ email: "nu-e-email" }).problems).toEqual(["Email: adresă invalidă."]);
    expect(proposalChanges({ dateOfBirth: "2999-01-01" }).problems).toEqual(["Data nașterii: dată invalidă."]);
    expect(proposalChanges({ cnp: "2900315123452", dateOfBirth: "1991-03-15" }).problems).toEqual([
      "Data nașterii nu se potrivește cu CNP-ul.",
    ]);
    expect(proposalChanges({ firstName: "x".repeat(81) }).problems).toEqual(["Prenume: cel mult 80 de caractere."]);
  });
});

describe("proposalDiff: what the reviewer sees before accepting (old → new)", () => {
  const record: IdentitySnapshot = {
    firstName: "Ioana",
    familyName: "Pop",
    cnp: null,
    dateOfBirth: null,
    phone: "+40723456789",
    email: null,
    sex: null,
    citizenship: null,
    idDocType: null,
    idDocNumber: null,
    addressLine: "Str. Veche 1",
    addressCity: null,
    addressCounty: null,
    familyDoctor: null,
    insurance: { insured: null, houseCode: null, category: null, exemptionBasis: null, validFrom: null, validTo: null },
  };

  it("lists only what changes, in the reviewer's words", () => {
    const c = proposalChanges({
      familyName: "Pop-Marin",
      cnp: "2900315123452",
      phone: "0723 456 789",
      addressLine: "Str. Nouă 2",
      familyDoctor: "Dr. Ene",
      insurance: { insured: "da" },
    });
    expect(proposalDiff(record, c)).toEqual([
      { label: "Nume", before: "Pop", after: "Pop-Marin" },
      { label: "CNP", before: null, after: "2900315123452" },
      { label: "Data nașterii", before: null, after: "15.03.1990" },
      { label: "Sex", before: null, after: "Feminin" },
      { label: "Adresă: stradă și număr", before: "Str. Veche 1", after: "Str. Nouă 2" },
      { label: "Medic de familie", before: null, after: "Dr. Ene" },
      { label: "Asigurat", before: null, after: "Da" },
    ]);
  });
});

describe("nothing is lost in silence (D11)", () => {
  it("a key the record does not have is a problem, not an empty acceptance", () => {
    expect(proposalChanges({ source: "portal", fullName: "Ioana Pop" }).problems).toEqual([
      "Câmpuri pe care fișa nu le are: fullName.",
    ]);
  });

  it("a birth date the record's CNP contradicts is a problem", () => {
    const record = {
      ...Object.fromEntries(
        ["firstName", "familyName", "dateOfBirth", "phone", "email", "sex", "citizenship", "idDocType", "idDocNumber",
          "addressLine", "addressCity", "addressCounty", "familyDoctor"].map((k) => [k, null]),
      ),
      cnp: "2900315123452",
      insurance: { insured: null, houseCode: null, category: null, exemptionBasis: null, validFrom: null, validTo: null },
    } as IdentitySnapshot;
    expect(recordProblems(record, proposalChanges({ dateOfBirth: "1990-03-16" }))).toEqual([
      "Data nașterii nu se potrivește cu CNP-ul din fișă.",
    ]);
    expect(recordProblems(record, proposalChanges({ dateOfBirth: "1990-03-15" }))).toEqual([]);
  });
});
