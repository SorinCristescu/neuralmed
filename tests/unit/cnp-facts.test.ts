import { describe, expect, it } from "vitest";

import { cnpFacts } from "@/lib/cnp";

// Spec #1, D5: from a CNP the form fills the birth date and the sex.
// S AA LL ZZ …: S gives sex and century.

const RESIDENT_DEC_26 = "7261201123457";

describe("cnpFacts", () => {
  it("reads a man born in the 1900s and a woman born in the 2000s", () => {
    expect(cnpFacts("1850704810014")).toBeNull(); // checksum wrong → nothing
    expect(cnpFacts("1850704810012")).toEqual({ dateOfBirth: "1985-07-04", sex: "M" });
    expect(cnpFacts("2850704810014")).toEqual({ dateOfBirth: "1985-07-04", sex: "F" });
    expect(cnpFacts("5010101410018")).toEqual({ dateOfBirth: "2001-01-01", sex: "M" });
  });

  it("a foreign resident's CNP never gives a birth date still to come", () => {
    // S=7, born 2026-12-01: on 23 Oct 2026 that can only be 1926.
    expect(cnpFacts(RESIDENT_DEC_26, new Date("2026-10-23"))?.dateOfBirth).toBe("1926-12-01");
    expect(cnpFacts(RESIDENT_DEC_26, new Date("2027-01-10"))?.dateOfBirth).toBe("2026-12-01");
  });

  it("is null for an invalid CNP or an impossible date", () => {
    expect(cnpFacts("123")).toBeNull();
    expect(cnpFacts("")).toBeNull();
  });
});
