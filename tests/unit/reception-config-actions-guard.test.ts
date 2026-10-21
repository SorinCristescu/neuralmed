import { beforeEach, describe, expect, it, vi } from "vitest";

// Every Configurare recepție config action refuses callers without the
// `reception` capability, before touching the store or the audit log.

const ctx = vi.fn();
vi.mock("@/lib/auth/platform-context", () => ({ getPlatformContext: () => ctx() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const audit = vi.fn(async () => undefined);
vi.mock("@/lib/db/audit/log", () => ({ logPlatformAction: audit }));
const store = new Proxy(
  {},
  {
    get: (_t, key) =>
      key === "then" ? undefined : vi.fn(async () => {
        throw new Error(`store reached: ${String(key)}`);
      }),
  },
);
vi.mock("@/features/reception/config/store", () => store);

const actions = await import("@/features/reception-lab/server/configActions");
const ID = "00000000-0000-4000-8000-000000000001";
const CALLS: [string, unknown[]][] = [
  ["getReceptionEditor", []],
  ["saveReceptionDraftAction", [{}, new Date().toISOString()]],
  ["publishReceptionConfigAction", [null]],
  ["restoreReceptionVersionAction", [ID]],
];

beforeEach(() => {
  ctx.mockReset();
  audit.mockClear();
});

describe("reception config actions guard", () => {
  it("covers every exported action", () => {
    expect(Object.keys(actions).sort()).toEqual(CALLS.map(([n]) => n).sort());
  });
  for (const [who, value] of [
    ["signed-out", null],
    ["marketer", { clerkUserId: "u", isSuperAdmin: false, platformRole: "marketer" }],
    ["sales", { clerkUserId: "u", isSuperAdmin: false, platformRole: "sales" }],
    ["financial", { clerkUserId: "u", isSuperAdmin: false, platformRole: "financial" }],
  ] as const) {
    it(`refuses ${who}`, async () => {
      ctx.mockResolvedValue(value);
      for (const [name, args] of CALLS) {
        const fn = (actions as Record<string, (...a: unknown[]) => Promise<unknown>>)[name];
        const res = await fn(...args);
        expect(res === null || (res as { ok?: boolean }).ok === false, name).toBe(true);
      }
      expect(audit).not.toHaveBeenCalled();
    });
  }
});
