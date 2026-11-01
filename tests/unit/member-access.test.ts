import { describe, expect, it } from "vitest";

import {
  checkMemberChange,
  isEffectiveAdmin,
  memberAccess,
  MemberSuspendedError,
  type MemberChangeInput,
} from "@/features/members/access";

// 7.12 (#178): who may change a member's role, admin grant and access.

const NOW = new Date("2026-11-02T10:00:00Z");
const TOMORROW = new Date("2026-11-03T10:00:00Z");
const YESTERDAY = new Date("2026-11-01T10:00:00Z");

function input(over: Partial<MemberChangeInput> = {}): MemberChangeInput {
  return {
    caller: { memberId: "admin", isAdmin: true },
    target: { id: "m1", isOwner: false, isAdmin: false, adminUntil: null, status: "active" },
    change: {},
    otherPermanentAdmins: 1,
    now: NOW,
    ...over,
  };
}

describe("isEffectiveAdmin", () => {
  it("a permanent admin is an admin", () => {
    expect(isEffectiveAdmin({ isAdmin: true, adminUntil: null, status: "active" }, NOW)).toBe(true);
  });
  it("a temporary admin is an admin until the date, not after", () => {
    expect(isEffectiveAdmin({ isAdmin: true, adminUntil: TOMORROW, status: "active" }, NOW)).toBe(true);
    expect(isEffectiveAdmin({ isAdmin: true, adminUntil: YESTERDAY, status: "active" }, NOW)).toBe(false);
  });
  it("a suspended admin is not an admin", () => {
    expect(isEffectiveAdmin({ isAdmin: true, adminUntil: null, status: "suspended" }, NOW)).toBe(false);
  });
  it("a non-admin is never an admin", () => {
    expect(isEffectiveAdmin({ isAdmin: false, adminUntil: TOMORROW, status: "active" }, NOW)).toBe(false);
  });
});

describe("checkMemberChange", () => {
  it("only an admin changes members", () => {
    const r = checkMemberChange(input({ caller: { memberId: "x", isAdmin: false }, change: { status: "suspended" } }));
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });

  it("a physician needs a specialty", () => {
    expect(checkMemberChange(input({ change: { clinicalRole: { role: "physician" } } }))).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(
      checkMemberChange(input({ change: { clinicalRole: { role: "physician", specialty: "cardiologie" } } })),
    ).toEqual({ ok: true });
  });

  it("the titular cannot be suspended", () => {
    const r = checkMemberChange(
      input({ target: { id: "m1", isOwner: true, isAdmin: true, adminUntil: null, status: "active" }, change: { status: "suspended" } }),
    );
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN", message: expect.stringContaining("Titularul") });
  });

  it("nobody suspends their own account", () => {
    const r = checkMemberChange(
      input({ target: { id: "admin", isOwner: false, isAdmin: true, adminUntil: null, status: "active" }, change: { status: "suspended" } }),
    );
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN", message: expect.stringContaining("propriul") });
  });

  it("suspending the last active admin is refused", () => {
    const r = checkMemberChange(
      input({
        target: { id: "m1", isOwner: false, isAdmin: true, adminUntil: null, status: "active" },
        change: { status: "suspended" },
        otherPermanentAdmins: 0,
      }),
    );
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });

  it("a colleague can be suspended and reactivated", () => {
    expect(checkMemberChange(input({ change: { status: "suspended" } }))).toEqual({ ok: true });
    expect(
      checkMemberChange(
        input({ target: { id: "m1", isOwner: false, isAdmin: false, adminUntil: null, status: "suspended" }, change: { status: "active" } }),
      ),
    ).toEqual({ ok: true });
  });

  it("a temporary admin grant must end in the future", () => {
    expect(checkMemberChange(input({ change: { admin: { isAdmin: true, until: YESTERDAY } } }))).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(checkMemberChange(input({ change: { admin: { isAdmin: true, until: TOMORROW } } }))).toEqual({ ok: true });
  });

  it("making the last admin temporary or removing their admin is refused", () => {
    const lastAdmin = { id: "m1", isOwner: false, isAdmin: true, adminUntil: null, status: "active" as const };
    expect(
      checkMemberChange(input({ target: lastAdmin, otherPermanentAdmins: 0, change: { admin: { isAdmin: false, until: null } } })),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(
      checkMemberChange(input({ target: lastAdmin, otherPermanentAdmins: 0, change: { admin: { isAdmin: true, until: TOMORROW } } })),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });

  it("a suspended member cannot be made an admin", () => {
    const r = checkMemberChange(
      input({
        target: { id: "m1", isOwner: false, isAdmin: false, adminUntil: null, status: "suspended" },
        change: { admin: { isAdmin: true, until: null } },
      }),
    );
    expect(r).toMatchObject({ ok: false, code: "VALIDATION" });
  });
});

describe("memberAccess (every practice-context resolver)", () => {
  it("refuses a suspended member", () => {
    expect(() => memberAccess({ status: "suspended", isAdmin: true, adminUntil: null })).toThrow(MemberSuspendedError);
  });
  it("drops a lapsed temporary admin grant", () => {
    expect(memberAccess({ status: "active", isAdmin: true, adminUntil: new Date(Date.now() - 1000) })).toEqual({
      isAdmin: false,
    });
    expect(memberAccess({ status: "active", isAdmin: true, adminUntil: new Date(Date.now() + 60_000) })).toEqual({
      isAdmin: true,
    });
  });
});
