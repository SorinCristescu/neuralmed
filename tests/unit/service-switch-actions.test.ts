import { beforeEach, describe, expect, it, vi } from "vitest";

// Platform → Clienți switches (0103): the audit row must fit audit.platform_log,
// whose resource_id is a UUID. The «Demo» row has no UUID — passing "demo"
// made every demo flip throw after the switch was already saved.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const audit = vi.hoisted(() => ({ log: vi.fn(async (entry: { resourceId?: string }) => void entry) }));
const db = vi.hoisted(() => {
  const chain: Record<string, unknown> = {};
  for (const k of ["update", "set", "where", "insert", "values", "onConflictDoUpdate"]) chain[k] = () => chain;
  chain.returning = async () => [{ id: "x" }];
  chain.then = (resolve: (v: unknown) => void) => resolve(undefined);
  return chain;
});

vi.mock("@/lib/db/audit/log", () => ({ logPlatformAction: audit.log }));
vi.mock("@/lib/db/tier1/client", () => ({ db1: db }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/platform-context", () => ({
  getPlatformContext: async () => ({ clerkUserId: "user_admin", isSuperAdmin: true, role: null }),
}));
vi.mock("@/lib/auth/platform-capabilities", () => ({ platformCaps: () => ({ databases: true }) }));

import { setClientService, setDemoService } from "@/features/platform/server/serviceSwitchActions";

describe("service switch actions — audit rows", () => {
  beforeEach(() => audit.log.mockClear());

  it("logs the demo flip without a non-UUID resource id", async () => {
    expect(await setDemoService({ service: "whatsapp", enabled: false })).toEqual({ ok: true });
    const entry = audit.log.mock.calls[0][0];
    expect(entry.resourceId === undefined || UUID.test(entry.resourceId)).toBe(true);
  });

  it("logs a client's flip against the practice id", async () => {
    const id = "0b6f8f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    expect(await setClientService({ practiceId: id, service: "voice", enabled: false })).toEqual({ ok: true });
    expect(audit.log.mock.calls[0][0].resourceId).toBe(id);
  });
});
