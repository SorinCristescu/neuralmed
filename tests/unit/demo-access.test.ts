import { describe, expect, it } from "vitest";

import {
  ACCESS_DAYS,
  accessState,
  decideIssue,
  expiryAfterConfirm,
  signAccessToken,
  verifyAccessToken,
} from "@/features/demo/access";

// The prospect access link (docs/plans/demo-lansare-si-linkuri.md): a signed
// id, valid 14 days, one open access per e-mail, at most 2 in 90 days.

const SECRET = "test-secret-at-least-32-characters-long";
const ID = "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f";
const NOW = new Date("2026-10-21T10:00:00Z");
const day = 86_400_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

describe("access token", () => {
  it("round-trips the id", () => {
    expect(verifyAccessToken(signAccessToken(ID, SECRET), SECRET)).toBe(ID);
  });

  it("is the same token every time, so the link can be re-sent", () => {
    expect(signAccessToken(ID, SECRET)).toBe(signAccessToken(ID, SECRET));
  });

  it("refuses a tampered signature, another id or another secret", () => {
    const token = signAccessToken(ID, SECRET);
    expect(verifyAccessToken(`${token.slice(0, -1)}x`, SECRET)).toBeNull();
    const other = "1b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f";
    expect(verifyAccessToken(`${other}.${token.split(".")[1]}`, SECRET)).toBeNull();
    expect(verifyAccessToken(token, `${SECRET}x`)).toBeNull();
  });

  it("refuses garbage", () => {
    for (const t of ["", ".", "abc", `${ID}.`, `not-a-uuid.${"a".repeat(43)}`]) {
      expect(verifyAccessToken(t, SECRET)).toBeNull();
    }
  });
});

describe("accessState", () => {
  it("is active until the expiry, then expired; revoked wins", () => {
    const a = { expiresAt: at(day), revokedAt: null };
    expect(accessState(a, NOW)).toBe("active");
    expect(accessState(a, at(day))).toBe("expired");
    expect(accessState({ ...a, revokedAt: NOW }, NOW)).toBe("revoked");
  });
});

describe("decideIssue", () => {
  const open = { expiresAt: at(5 * day), revokedAt: null, lastSentAt: at(-2 * 3_600_000) };

  it("issues a new access when there is none, valid 14 days", () => {
    const d = decideIssue({ open: null, issuedInWindow: 0, now: NOW });
    expect(d).toEqual({ kind: "new", expiresAt: at(ACCESS_DAYS * day) });
  });

  it("re-sends the open access instead of issuing a second one", () => {
    expect(decideIssue({ open, issuedInWindow: 1, now: NOW })).toEqual({ kind: "resend" });
  });

  it("re-sends at most once per hour", () => {
    const recent = { ...open, lastSentAt: at(-30 * 60_000) };
    expect(decideIssue({ open: recent, issuedInWindow: 1, now: NOW })).toEqual({ kind: "throttled" });
  });

  it("stops at 2 accesses per e-mail in 90 days", () => {
    expect(decideIssue({ open: null, issuedInWindow: 2, now: NOW })).toEqual({ kind: "cap" });
    expect(decideIssue({ open: null, issuedInWindow: 1, now: NOW }).kind).toBe("new");
  });

  it("lets staff issue past the cap, but still re-sends an open access", () => {
    expect(decideIssue({ open: null, issuedInWindow: 2, now: NOW, override: true })).toEqual({
      kind: "new",
      expiresAt: at(ACCESS_DAYS * day),
    });
    expect(decideIssue({ open, issuedInWindow: 3, now: NOW, override: true })).toEqual({ kind: "resend" });
  });
});

describe("expiryAfterConfirm", () => {
  it("moves the expiry to the meeting day + 14 days when that is later", () => {
    const current = at(3 * day);
    expect(expiryAfterConfirm(current, ["2026-10-30"], NOW)).toEqual(
      new Date("2026-11-13T21:59:59.999Z"),
    );
  });

  it("never shortens an access", () => {
    const current = at(20 * day);
    expect(expiryAfterConfirm(current, ["2026-10-22"], NOW)).toEqual(current);
  });

  it("ignores a meeting further than 60 days away and a request without days", () => {
    const current = at(3 * day);
    expect(expiryAfterConfirm(current, ["2027-03-01"], NOW)).toEqual(current);
    expect(expiryAfterConfirm(current, [], NOW)).toEqual(current);
  });
});
