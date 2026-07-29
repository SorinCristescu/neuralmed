import { describe, expect, it } from "vitest";

import { ageYears } from "../../src/lib/age";

// Calendar-accurate age (lib/age) — shown on the patient record and given to
// the assistant instead of the birth date. The birthday boundary is the whole
// point: the ms/365.25 shortcut this replaced is off by one around birthdays.

describe("ageYears", () => {
  const now = new Date("2026-07-29T12:00:00");

  it("counts completed years only", () => {
    expect(ageYears("1971-10-22", now)).toBe(54); // birthday not yet reached
    expect(ageYears("1971-07-29", now)).toBe(55); // birthday is today
    expect(ageYears("1971-07-28", now)).toBe(55); // birthday just passed
    expect(ageYears("1971-07-30", now)).toBe(54); // birthday tomorrow
  });

  it("handles the degenerate inputs", () => {
    expect(ageYears(null, now)).toBeNull();
    expect(ageYears(undefined, now)).toBeNull();
    expect(ageYears("not-a-date", now)).toBeNull();
    expect(ageYears("2030-01-01", now)).toBeNull(); // future DOB — bad data, not "-4"
    expect(ageYears("2026-01-10", now)).toBe(0); // infant: zero, not null
  });
});
