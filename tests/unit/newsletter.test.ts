import { describe, expect, it } from "vitest";

import { newsletterSchema } from "@/features/platform/newsletterSchema";

// The /contact newsletter trust boundary: bad emails rejected, honeypot
// content rejected at the schema level (the action then fakes success for
// a filled honeypot — but an over-long one never reaches it).
describe("newsletterSchema", () => {
  it("accepts a plain email and defaults the language", () => {
    const r = newsletterSchema.safeParse({ email: "dr@cabinet.ro" });
    expect(r.success).toBe(true);
    expect(r.success && r.data.lang).toBe("ro");
  });
  it("rejects malformed emails and unknown languages", () => {
    expect(newsletterSchema.safeParse({ email: "nope" }).success).toBe(false);
    expect(newsletterSchema.safeParse({ email: "a@b.ro", lang: "de" }).success).toBe(false);
  });
  it("keeps the honeypot empty-only", () => {
    expect(newsletterSchema.safeParse({ email: "a@b.ro", website: "" }).success).toBe(true);
    expect(newsletterSchema.safeParse({ email: "a@b.ro", website: "x" }).success).toBe(false);
  });
});
