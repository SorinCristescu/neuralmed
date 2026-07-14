import { describe, expect, it } from "vitest";

import {
  normalizePhone,
  roPhoneVariants,
  toRoE164,
} from "@/features/schedule/server/appointments";

// Phase-3 review: staff-typed national numbers ("07…") and the WhatsApp
// channel's E.164 ("+407…") are the same number in two spellings.

describe("roPhoneVariants", () => {
  it("maps between RO national and E.164 spellings", () => {
    expect(roPhoneVariants("+40722123456").sort()).toEqual(
      ["+40722123456", "0722123456"].sort(),
    );
    expect(roPhoneVariants("0722 123 456").sort()).toEqual(
      ["+40722123456", "0722123456"].sort(),
    );
  });

  it("leaves non-RO shapes alone", () => {
    expect(roPhoneVariants("+4915112345678")).toEqual(["+4915112345678"]);
    expect(roPhoneVariants("021 555 1234")).toEqual(["0215551234"]);
  });
});

describe("toRoE164", () => {
  it("converts national mobiles and passes through international", () => {
    expect(toRoE164("0722123456")).toBe("+40722123456");
    expect(toRoE164("+40722123456")).toBe("+40722123456");
    expect(toRoE164("+4915112345678")).toBe("+4915112345678");
  });

  it("refuses shapes it cannot address", () => {
    expect(toRoE164("0215551234")).toBeNull(); // RO landline, not 07…
    expect(toRoE164("12345")).toBeNull();
  });
});

describe("normalizePhone", () => {
  it("strips separators only", () => {
    expect(normalizePhone("0722-123.456")).toBe("0722123456");
  });
});
