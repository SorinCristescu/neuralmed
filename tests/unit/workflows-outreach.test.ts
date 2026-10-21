import { beforeEach, describe, expect, it, vi } from "vitest";

import { createNodeContext, NodeError, type NodeDef } from "@/features/workflows/registry";
import { readUnsubscribeToken, unsubscribeToken } from "@/features/workflows/unsubscribe";
import type { Item } from "@/features/workflows/types";

// Outreach e-mail (docs/plans/automatizari.md, step 16): opt-outs are
// skipped, sends are capped and logged, marketing mail carries an
// unsubscribe link that only works for its own address.

const SECRET = "test-workflow-secret-at-least-32-characters";

const send = vi.hoisted(() => vi.fn(async () => true));
const outreach = vi.hoisted(() => ({
  fromAddresses: vi.fn(() => ["NeuralMed <noreply@neuralmed.ro>", "Sorin <sorin@neuralmed.ro>"]),
  globalDailyCap: vi.fn(() => 500),
  isOptedOut: vi.fn<(email: string, list?: string) => Promise<boolean>>(async () => false),
  sentWithin: vi.fn<(workflowId: string, hash: string, days?: number) => Promise<boolean>>(async () => false),
  sentToday: vi.fn(async () => ({ workflow: 0, all: 0 })),
  logSend: vi.fn(async () => undefined),
  recipientHash: vi.fn((e: string) => `h:${e}`),
  unsubscribeUrl: vi.fn((e: string, l: string) => `https://app.test/dezabonare/${l}-${e}`),
}));
vi.mock("@/features/notifications/server/email", () => ({ sendViaResend: send }));
vi.mock("@/features/workflows/server/outreach", () => outreach);
vi.mock("@/features/workflows/server/recipients", () => ({ internalRecipients: async () => ["ana@neuralmed.ro"] }));
vi.mock("@/features/platform/server/staffNotify", () => ({ notifyPlatformStaff: vi.fn() }));

const { emailNode } = await import("@/features/workflows/nodes/actions");

function run(params: Record<string, unknown>, items: Item[], mode: "live" | "test" = "live") {
  const ctx = createNodeContext({
    mode,
    runId: "r1",
    workflowId: "w1",
    trigger: {},
    nodes: {},
    now: new Date("2026-10-21T08:00:00Z"),
    def: emailNode as NodeDef<unknown>,
    node: { id: "n", type: "email", name: "E-mail", params, position: { x: 0, y: 0 } },
  });
  return emailNode.execute(ctx as never, items, { main: items });
}

const base = { to: "{{ $json.email }}", subject: "Salut", text: "Bună ziua" };

beforeEach(() => vi.clearAllMocks());

describe("unsubscribe token", () => {
  it("round-trips the address and the list, and refuses a forged one", () => {
    const token = unsubscribeToken("Dr@X.ro", "cold", SECRET);
    expect(readUnsubscribeToken(token, SECRET)).toEqual({ email: "dr@x.ro", list: "cold" });
    const [payload] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ e: "alt@x.ro", l: "cold" })).toString("base64url");
    expect(readUnsubscribeToken(`${forged}.${token.split(".")[1]}`, SECRET)).toBeNull();
    expect(readUnsubscribeToken(token, `${SECRET}x`)).toBeNull();
    expect(readUnsubscribeToken(payload, SECRET)).toBeNull();
  });
});

describe("Trimite e-mail, marketing", () => {
  const params = { ...base, mode: "marketing", list: "cold" };

  it("adds the unsubscribe link and one-click headers, and logs the send", async () => {
    const out = await run({ ...params, html: "<p>Bună ziua</p>" }, [{ email: "a@x.ro" }]);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "a@x.ro",
        text: expect.stringContaining("Dezabonare: https://app.test/dezabonare/cold-a@x.ro"),
        html: expect.stringContaining('href="https://app.test/dezabonare/cold-a@x.ro"'),
        headers: {
          "List-Unsubscribe": "<https://app.test/api/dezabonare/cold-a@x.ro>",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    );
    expect(outreach.logSend).toHaveBeenCalledWith("w1", "r1", "h:a@x.ro");
    expect(out.main[0].email).toEqual({ sent: true });
  });

  it("skips opted-out addresses and recent recipients, and says why", async () => {
    outreach.isOptedOut.mockImplementation(async (e: string) => e === "out@x.ro");
    outreach.sentWithin.mockImplementation(async (_w: string, h: string) => h === "h:recent@x.ro");
    const out = await run(params, [{ email: "out@x.ro" }, { email: "recent@x.ro" }, { email: "ok@x.ro" }]);
    expect(out.main.map((i) => i.email)).toEqual([
      { sent: false, skipped: "dezabonat" },
      { sent: false, skipped: "a primit deja un e-mail în ultimele 30 zile" },
      { sent: true },
    ]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("stops at the workflow's daily cap", async () => {
    outreach.sentToday.mockResolvedValue({ workflow: 1, all: 1 });
    const out = await run({ ...params, dailyCap: 2 }, [{ email: "a@x.ro" }, { email: "b@x.ro" }]);
    expect(out.main.map((i) => (i.email as { sent: boolean }).sent)).toEqual([true, false]);
    expect(out.main[1].email).toMatchObject({ skipped: "plafonul zilnic de e-mailuri a fost atins" });
  });
});

describe("Trimite e-mail, other modes", () => {
  it("sends a transactional e-mail without an unsubscribe link", async () => {
    await run({ ...base, mode: "transactional" }, [{ email: "a@x.ro" }]);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: "Bună ziua", headers: undefined }));
    expect(outreach.isOptedOut).not.toHaveBeenCalled();
  });

  it("keeps internal mode to the platform team", async () => {
    await expect(run(base, [{ email: "client@x.ro" }])).rejects.toBeInstanceOf(NodeError);
    await run(base, [{ email: "ana@neuralmed.ro" }]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("refuses a sender that is not on the list", async () => {
    await expect(run({ ...base, mode: "transactional", from: "x@evil.ro" }, [{ email: "a@x.ro" }])).rejects.toThrow(/nu este aprobată/);
  });

  it("only simulates in a test run, and logs nothing", async () => {
    await run({ ...base, mode: "marketing" }, [{ email: "a@x.ro" }], "test");
    expect(send).not.toHaveBeenCalled();
    expect(outreach.logSend).not.toHaveBeenCalled();
  });
});
