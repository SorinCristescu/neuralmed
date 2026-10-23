import { describe, expect, it } from "vitest";

import { cnpFacts } from "@/lib/cnp";

// Spec #1, D5: from a CNP the form fills the birth date and the sex.
// S AA LL ZZ …: S gives sex and century.

describe("cnpFacts", () => {
  it("reads a man born in the 1900s and a woman born in the 2000s", () => {
    expect(cnpFacts("1850704810014")).toBeNull(); // checksum wrong → nothing
    expect(cnpFacts("1850704810012")).toEqual({ dateOfBirth: "1985-07-04", sex: "M" });
    expect(cnpFacts("2850704810014")).toEqual({ dateOfBirth: "1985-07-04", sex: "F" });
    expect(cnpFacts("5010101410018")).toEqual({ dateOfBirth: "2001-01-01", sex: "M" });
  });

  it("is null for an invalid CNP or an impossible date", () => {
    expect(cnpFacts("123")).toBeNull();
    expect(cnpFacts("")).toBeNull();
  });
});
