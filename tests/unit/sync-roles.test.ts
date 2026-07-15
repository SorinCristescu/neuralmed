import { describe, expect, it } from "vitest";
import { isClerkAdmin } from "@/features/onboarding/server/sync";

describe("isClerkAdmin", () => {
  it("org:admin is admin", () => expect(isClerkAdmin("org:admin")).toBe(true));
  it("org:member is not admin", () => expect(isClerkAdmin("org:member")).toBe(false));
  it("unknown role is not admin", () => expect(isClerkAdmin("org:physician")).toBe(false));
});
