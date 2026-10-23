import { describe, expect, it } from "vitest";

import { mergeIdentity, typedNameMatches, type MergeRecord } from "@/features/patients/merge";
import { mergeInputSchema } from "@/features/patients/merge-input";

// Unirea fișelor (spec #1, D16): the identity comes from the Fișa principală,
// its empty fields are filled from the other record, and where both hold
// different values a person chooses. Two different valid CNPs are two people.

const blank: MergeRecord = {
  fullName: "",
  cnpValid: false,
  first_name: null,
  family_name: null,
  cnp: null,
  date_of_birth: null,
  sex: null,
  phone: null,
  email: null,
  citizenship: null,
  id_doc_type: null,
  id_doc_number: null,
  address_line: null,
  address_city: null,
  address_county: null,
  family_doctor: null,
};

const keep: MergeRecord = {
  ...blank,
  fullName: "Ioana Pop",
  first_name: "Ioana",
  family_name: "Pop",
  phone: "+40723111222",
  address_line: "Str. Veche 1",
};
const absorb: MergeRecord = {
  ...blank,
  fullName: "Ioana Pop-Marin",
  first_name: "Ioana",
  family_name: "Pop-Marin",
  cnp: "2900315123452",
  cnpValid: true,
  date_of_birth: "1990-03-15",
  phone: "+40733000000",
};

describe("mergeIdentity", () => {
  it("keeps the main record, fills its empty fields, and asks where both differ", () => {
    const m = mergeIdentity(keep, absorb, {});
    expect(m.blocked).toBeNull();
    expect(m.identity).toMatchObject({
      first_name: "Ioana",
      family_name: "Pop",
      cnp: "2900315123452",
      cnp_valid: true,
      date_of_birth: "1990-03-15",
      phone: "+40723111222",
      address_line: "Str. Veche 1",
    });
    expect(m.rows.filter((r) => r.conflict).map((r) => r.field)).toEqual(["family_name", "phone"]);
  });

  it("takes the other record's value where the person chose it", () => {
    const m = mergeIdentity(keep, absorb, { family_name: "absorb", phone: "absorb" });
    expect(m.identity).toMatchObject({ family_name: "Pop-Marin", phone: "+40733000000" });
    expect(m.fullName).toBe("Ioana Pop-Marin");
  });

  it("refuses two different valid CNPs", () => {
    const m = mergeIdentity({ ...keep, cnp: "1961118234561", cnpValid: true }, absorb, {});
    expect(m.blocked).toBe("Fișele au CNP-uri valide diferite: sunt două persoane și nu se pot uni.");
  });

  it("the same value written differently is no conflict", () => {
    const m = mergeIdentity({ ...keep, family_name: "pop" }, { ...absorb, family_name: "Pop", phone: null }, {});
    expect(m.rows.filter((r) => r.conflict)).toEqual([]);
  });
});

describe("typedNameMatches (the confirmation)", () => {
  it("accepts the name typed in any case, without diacritics", () => {
    expect(typedNameMatches(" ioana  pop-marin ", "Ioana Pop-Marin")).toBe(true);
    expect(typedNameMatches("Stefan Radut", "Ștefan Răduț")).toBe(true);
  });
  it("refuses anything else", () => {
    expect(typedNameMatches("Ioana", "Ioana Pop-Marin")).toBe(false);
    expect(typedNameMatches("", "Ioana Pop")).toBe(false);
  });
});

describe("mergeInputSchema (what the merge screen sends)", () => {
  const ids = { keepId: "51671eaf-5d77-44de-8318-fd720908c66b", absorbId: "8112ca1b-3b0b-4869-8846-fe5a61ff0d8c" };

  it("accepts a merge where nothing had to be chosen", () => {
    expect(mergeInputSchema.safeParse({ ...ids, choices: {}, typedName: "Andra Popovici" }).success).toBe(true);
  });

  it("accepts the fields a person chose, and only known fields", () => {
    expect(mergeInputSchema.safeParse({ ...ids, choices: { phone: "absorb" }, typedName: "x" }).success).toBe(true);
    expect(mergeInputSchema.safeParse({ ...ids, choices: { shoe_size: "absorb" }, typedName: "x" }).success).toBe(false);
  });
});
