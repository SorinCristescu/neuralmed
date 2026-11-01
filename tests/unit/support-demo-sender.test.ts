import { describe, expect, it } from "vitest";

import { demoSenderFrom } from "@/features/support/demo-sender";

// Who a demo visitor is, as production decides it from the shared Clerk user
// (#228): never from what the demo sends.

const NOW = new Date("2026-11-01T10:00:00Z");
const user = (publicMetadata: unknown) => ({ id: "user_1", fullName: "Ion Pop", email: "ion@example.com", publicMetadata });

describe("demoSenderFrom", () => {
  it("staff: a superAdmin, or a staff demo access", () => {
    expect(demoSenderFrom({ user: user({}), superAdmin: true, orgPractice: null, now: NOW })).toMatchObject({ source: "demo", demoKind: "staff" });
    expect(demoSenderFrom({ user: user({ demoAccess: { kind: "staff" } }), superAdmin: false, orgPractice: null, now: NOW })).toMatchObject({ demoKind: "staff" });
  });

  it("a prospect whose access is still open, with the access id", () => {
    const meta = { demoAccess: { kind: "prospect", accessId: "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f", expiresAt: "2026-11-10T00:00:00Z" } };
    expect(demoSenderFrom({ user: user(meta), superAdmin: false, orgPractice: null, now: NOW })).toEqual({
      source: "demo",
      demoKind: "prospect",
      clerkUserId: "user_1",
      demoAccessId: "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f",
      practiceId: null,
      name: "Ion Pop",
      email: "ion@example.com",
    });
  });

  it("refuses a prospect whose access has expired", () => {
    const meta = { demoAccess: { kind: "prospect", accessId: "x", expiresAt: "2026-10-01T00:00:00Z" } };
    expect(demoSenderFrom({ user: user(meta), superAdmin: false, orgPractice: null, now: NOW })).toBeNull();
  });

  it("a member of a real cabinet trying its demo, with that cabinet", () => {
    expect(demoSenderFrom({ user: user({}), superAdmin: false, orgPractice: "p-1", now: NOW })).toMatchObject({ demoKind: "org", practiceId: "p-1" });
  });

  it("refuses anyone else", () => {
    expect(demoSenderFrom({ user: user({}), superAdmin: false, orgPractice: null, now: NOW })).toBeNull();
    expect(demoSenderFrom({ user: null, superAdmin: false, orgPractice: null, now: NOW })).toBeNull();
  });
});
