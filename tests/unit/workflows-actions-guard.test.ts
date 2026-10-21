import { beforeEach, describe, expect, it, vi } from "vitest";

// Every Automatizări server action refuses callers without the `workflows`
// capability, before touching any data (docs/plans/automatizari.md, step 9).

const ctx = vi.fn();
vi.mock("@/lib/auth/platform-context", () => ({ getPlatformContext: () => ctx() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const audit = vi.fn(async () => undefined);
vi.mock("@/lib/db/audit/log", () => ({ logPlatformAction: audit }));

// The data layer must never be reached by a refused caller.
const data = new Proxy(
  {},
  {
    get: (_t, key) =>
      key === "then" ? undefined : vi.fn(async () => {
        throw new Error(`data layer reached: ${String(key)}`);
      }),
  },
);
vi.mock("@/features/workflows/server/workflows", () => data);
vi.mock("@/features/workflows/server/credentials", () => data);
vi.mock("@/features/workflows/server/approvals", () => data);

const actions = await import("@/features/workflows/server/workflowActions");

const ID = "00000000-0000-4000-8000-000000000001";
const CALLS: [string, unknown[]][] = [
  ["getWorkflowList", []],
  ["getWorkflowDetail", [ID]],
  ["createWorkflowAction", [{ name: "x" }]],
  ["saveDraftAction", [ID, { nodes: [], edges: [] }]],
  ["renameWorkflowAction", [ID, { name: "x" }]],
  ["publishWorkflowAction", [ID]],
  ["setWorkflowStatusAction", [ID, "paused"]],
  ["getVersions", [ID]],
  ["restoreVersionAction", [ID, ID]],
  ["runWorkflowNow", [ID, "test"]],
  ["getRuns", [{}]],
  ["getRunDetail", [ID]],
  ["cancelRunAction", [ID]],
  ["retryRunAction", [ID]],
  ["testNodeAction", [ID, "n", []]],
  ["getNodeCatalog", []],
  ["deleteWorkflowAction", [ID]],
  ["getCredentials", []],
  ["createCredentialAction", [{ type: "http_header", name: "x", secret: { header: "X-Key", value: "v" } }]],
  ["renameCredentialAction", [ID, "x"]],
  ["deleteCredentialAction", [ID]],
  ["testCredentialAction", [ID]],
  ["getWebhookInfo", [ID, "n"]],
  ["getApprovals", []],
  ["decideApprovalAction", [{ id: ID, decision: "approved", message: null }]],
];

beforeEach(() => {
  ctx.mockReset();
  audit.mockClear();
});

describe("workflow actions guard", () => {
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
        expect(res === null || (typeof res === "object" && res !== null && (res as { ok?: boolean }).ok === false), name).toBe(true);
      }
      expect(audit).not.toHaveBeenCalled();
    });
  }
});
