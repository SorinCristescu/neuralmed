import { describe, expect, it } from "vitest";

import { bearerMatches } from "@/lib/http/bearer";

// The shared-secret check of the server-to-server routes (voice turn, Suport relay).

describe("bearerMatches", () => {
  it("accepts the exact secret, with or without the Bearer prefix casing", () => {
    expect(bearerMatches("Bearer s3cret-value", "s3cret-value")).toBe(true);
    expect(bearerMatches("bearer s3cret-value", "s3cret-value")).toBe(true);
  });
  it("refuses a wrong, shorter, longer or missing secret, and fails closed without one configured", () => {
    expect(bearerMatches("Bearer wrong", "s3cret-value")).toBe(false);
    expect(bearerMatches("Bearer s3cret", "s3cret-value")).toBe(false);
    expect(bearerMatches("Bearer s3cret-value-x", "s3cret-value")).toBe(false);
    expect(bearerMatches(null, "s3cret-value")).toBe(false);
    expect(bearerMatches("Bearer ", "")).toBe(false);
    expect(bearerMatches("Bearer anything", undefined)).toBe(false);
  });
});
