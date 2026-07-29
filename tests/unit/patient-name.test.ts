import { describe, expect, it } from "vitest";

import { splitPatientName } from "../../src/lib/patient-name";

// The reception booking path feeds this a single spoken string and writes the
// result into tier2.patients.first_name/family_name (migration 0053). The DB
// trigger then rebuilds full_name as `concat_ws(' ', first_name, family_name)`
// — so a round-trip through split + concat must return the original string,
// otherwise a booking silently renames the patient.
const rejoin = (p: { firstName: string; familyName: string | null }) =>
  [p.firstName, p.familyName].filter(Boolean).join(" ");

describe("splitPatientName", () => {
  it("splits a two-part Romanian name, given name first", () => {
    expect(splitPatientName("Ion Popescu")).toEqual({
      firstName: "Ion",
      familyName: "Popescu",
    });
  });

  it("keeps a single token as the given name, with no family name", () => {
    expect(splitPatientName("Ion")).toEqual({
      firstName: "Ion",
      familyName: null,
    });
  });

  it("puts every token after the first into the family name", () => {
    expect(splitPatientName("Ana Maria Popescu")).toEqual({
      firstName: "Ana",
      familyName: "Maria Popescu",
    });
  });

  it("survives the DB round-trip for the shapes reception produces", () => {
    for (const name of [
      "Ion Popescu",
      "Ion",
      "Ana Maria Popescu",
      "Ștefan Nistor",
    ]) {
      expect(rejoin(splitPatientName(name))).toBe(name);
    }
  });

  it("normalizes surrounding and repeated whitespace", () => {
    expect(splitPatientName("  Ion   Popescu  ")).toEqual({
      firstName: "Ion",
      familyName: "Popescu",
    });
  });

  it("does not invent a name from an empty string", () => {
    expect(splitPatientName("   ")).toEqual({
      firstName: "",
      familyName: null,
    });
  });
});
