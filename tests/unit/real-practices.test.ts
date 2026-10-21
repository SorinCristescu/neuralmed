import { describe, expect, it } from "vitest";

import { isRealClerkOrgId } from "@/features/platform/realPractices";

// Platform → Clienți lists real cabinets only. A real cabinet is backed by a
// Clerk-issued organization id; the isolation-test fixtures invent theirs.

describe("isRealClerkOrgId", () => {
  it("accepts Clerk-issued organization ids", () => {
    expect(isRealClerkOrgId("org_3G6MokCrUmOnjKfXCD0hma4ZLjf")).toBe(true);
    expect(isRealClerkOrgId("org_3KmF19GXjlyfpegYZAXjYUc37fZ")).toBe(true);
  });

  it("rejects the ids test fixtures make up", () => {
    expect(isRealClerkOrgId("org_agent_5f1c2a")).toBe(false);
    expect(isRealClerkOrgId("org_test_7d0e9b4c-1a2b-4c3d-9e8f-001122334455")).toBe(false);
    expect(isRealClerkOrgId("org_q_a9f3")).toBe(false);
    expect(isRealClerkOrgId("org_e2e_booking")).toBe(false);
    expect(isRealClerkOrgId(null)).toBe(false);
  });
});
