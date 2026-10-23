import { describe, expect, it } from "vitest";

import { isRomanianPhone, phoneSearchPrefixes, phoneVariants, toE164 } from "@/lib/phone";

// One phone format everywhere (spec #1, D3): every spelling of a Romanian
// number becomes the same E.164 string; foreign numbers keep their prefix.

describe("toE164", () => {
  it("gives every spelling of a Romanian mobile the same E.164 form", () => {
    for (const typed of [
      "0722123456",
      "0722 123 456",
      "0722-123-456",
      "(0722) 123.456",
      "+40722123456",
      "+40 722 123 456",
      "0040722123456",
      "40722123456",
      "722123456",
    ]) {
      expect(toE164(typed), typed).toBe("+40722123456");
    }
  });

  it("reads the international spelling that keeps the national 0", () => {
    expect(toE164("+40 (0)722 123 456")).toBe("+40722123456");
    expect(toE164("+400722123456")).toBe("+40722123456");
    expect(toE164("00400722123456")).toBe("+40722123456");
  });

  it("handles Romanian landlines the same way", () => {
    expect(toE164("021 312 3456")).toBe("+40213123456");
    expect(toE164("0311234567")).toBe("+40311234567");
    expect(toE164("+40213123456")).toBe("+40213123456");
  });

  it("keeps a foreign number with its country prefix", () => {
    expect(toE164("+49 151 1234 5678")).toBe("+4915112345678");
    expect(toE164("0049 151 1234 5678")).toBe("+4915112345678");
    expect(toE164("+33612345678")).toBe("+33612345678");
  });

  it("refuses what is not a phone number", () => {
    for (const typed of ["", "   ", "abc", "12345", "0822123456", "+40 12", "+4072212345678", "+12"]) {
      expect(toE164(typed), typed).toBeNull();
    }
  });

  it("never guesses a country for a bare foreign-looking number", () => {
    expect(toE164("4915112345678")).toBeNull();
  });
});

describe("phoneVariants", () => {
  it("lists the E.164 form and the national spelling older records may hold", () => {
    expect(phoneVariants("0722 123 456").sort()).toEqual(["+40722123456", "0040722123456", "0722123456"]);
    expect(phoneVariants("+40213123456").sort()).toEqual(["+40213123456", "0040213123456", "0213123456"]);
  });

  it("has a single form for a foreign number", () => {
    expect(phoneVariants("+33612345678").sort()).toEqual(["+33612345678", "0033612345678"]);
  });

  it("falls back to the digits as typed when the number is not valid", () => {
    expect(phoneVariants("12-345")).toEqual(["12345"]);
  });
});

describe("phoneSearchPrefixes", () => {
  it("finds an E.164 number from a national prefix, and the reverse", () => {
    expect(phoneSearchPrefixes("0722")?.sort()).toEqual(["+40722", "0722"]);
    expect(phoneSearchPrefixes("+40 722")?.sort()).toEqual(["+40722", "0722"]);
    expect(phoneSearchPrefixes("0040722")?.sort()).toEqual(["+40722", "0722"]);
    expect(phoneSearchPrefixes("0722 123 456")?.sort()).toEqual(["+40722123456", "0722123456"]);
  });

  it("finds a Romanian number typed without its leading 0", () => {
    expect(phoneSearchPrefixes("722 1")?.sort()).toEqual(["+407221", "07221", "7221"]);
  });

  it("keeps a foreign prefix as typed", () => {
    expect(phoneSearchPrefixes("+49 151")).toEqual(["+49151"]);
  });

  it("is null for text that is not a phone", () => {
    expect(phoneSearchPrefixes("Popescu")).toBeNull();
    expect(phoneSearchPrefixes("ana@x.ro")).toBeNull();
    expect(phoneSearchPrefixes("07")).toBeNull();
  });
});

describe("isRomanianPhone", () => {
  it("accepts a Romanian number in any spelling and nothing else", () => {
    expect(isRomanianPhone("0722 123 456")).toBe(true);
    expect(isRomanianPhone("+40 (0)21 312 3456")).toBe(true);
    expect(isRomanianPhone("+33612345678")).toBe(false);
    // An 11-digit slip is refused, not cut to 10 digits and accepted.
    expect(isRomanianPhone("0722 123 4567")).toBe(false);
  });
});
