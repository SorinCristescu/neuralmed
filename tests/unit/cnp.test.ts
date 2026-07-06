import { describe, expect, it } from "vitest";

import { isValidCnp } from "../../src/features/patients/cnp";

// 1 96 03 15 03 001 → weighted sum 185, 185 % 11 = 9 → control digit 9.
const VALID = "1960315030019";

describe("isValidCnp", () => {
  it("accepts a CNP with a correct control digit", () => {
    expect(isValidCnp(VALID)).toBe(true);
  });

  it("rejects a wrong control digit", () => {
    expect(isValidCnp("1960315030018")).toBe(false);
  });

  it("rejects malformed input", () => {
    expect(isValidCnp("")).toBe(false);
    expect(isValidCnp("196031503001")).toBe(false); // 12 digits
    expect(isValidCnp("19603150300191")).toBe(false); // 14 digits
    expect(isValidCnp("196031503001a")).toBe(false);
    expect(isValidCnp("0960315030019")).toBe(false); // S must be 1-9
  });

  it("rejects impossible dates", () => {
    expect(isValidCnp("1961315030019")).toBe(false); // month 13
    expect(isValidCnp("1960332030019")).toBe(false); // day 32
  });
});
