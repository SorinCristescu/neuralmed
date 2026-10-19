import { describe, expect, it } from "vitest";

import { normaliseParafa } from "@/lib/signing/parafa";

describe("normaliseParafa", () => {
  it("trims and uppercases", () => {
    expect(normaliseParafa("  c12345 ")).toEqual({ value: "C12345", warning: null });
  });

  it("removes inner spaces people type when copying from a stamp", () => {
    expect(normaliseParafa("C 123 45").value).toBe("C12345");
  });

  it("treats blank as cleared", () => {
    expect(normaliseParafa("   ")).toEqual({ value: null, warning: null });
  });

  it("warns, without refusing, when the code does not look like a CNAS parafă", () => {
    // CNAS XSD: physicianStencilNo, 5–6 uppercase letters or digits. Warned,
    // not refused — the hard check belongs to the CNAS XML builder.
    const r = normaliseParafa("ab-12");
    expect(r.value).toBe("AB-12");
    expect(r.warning).toMatch(/5–6/);
  });

  it("rejects codes longer than the column", () => {
    expect(() => normaliseParafa("X".repeat(33))).toThrow();
  });
});
