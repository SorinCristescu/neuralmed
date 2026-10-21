import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

// Webhook trigger (docs/plans/automatizari.md, step 13): a stable derived
// address, an HMAC signature check, a body cap and a per-minute limit.

vi.stubEnv("WORKFLOW_SECRET", "test-workflow-secret-at-least-32-characters");

// A chainable stand-in for drizzle: every query resolves to the next queued
// result, in call order.
const results = vi.hoisted(() => [] as unknown[][]);
const chain: Record<string, unknown> = {};
for (const m of ["select", "from", "innerJoin", "where", "limit"]) chain[m] = () => chain;
chain.then = (resolve: (v: unknown) => void) => resolve(results.shift() ?? []);
vi.mock("@/lib/db/tier1/client", () => ({ db1: chain }));
const startRun = vi.hoisted(() => vi.fn(async () => "run-1"));
vi.mock("@/features/workflows/server/runs", () => ({ startRun }));

const hooks = await import("@/features/workflows/server/webhooks");
const { POST } = await import("@/app/api/workflows/hooks/[token]/route");

const WF = "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f";
const token = hooks.webhookToken(WF, "hook");
const secret = hooks.webhookSigningSecret(WF, "hook");
const sign = (body: string) => createHmac("sha256", secret).update(body).digest("hex");
const trigger = (requireSignature = true) => [
  { workflowId: WF, versionId: "v1", config: { nodeId: "hook", requireSignature }, status: "active" },
];

const call = (body: string, headers: Record<string, string> = {}, t = token) =>
  POST(new Request(`https://app.test/api/workflows/hooks/${t}?src=crm`, { method: "POST", body, headers }), {
    params: Promise.resolve({ token: t }),
  });

beforeEach(() => {
  results.length = 0;
  startRun.mockClear();
});

describe("webhook address and signature", () => {
  it("is the same for the same workflow and node, different otherwise", () => {
    expect(hooks.webhookToken(WF, "hook")).toBe(token);
    expect(hooks.webhookToken(WF, "other")).not.toBe(token);
    expect(hooks.webhookSigningSecret(WF, "hook")).not.toBe(token);
  });

  it("accepts the hex HMAC of the body, with or without sha256=", () => {
    expect(hooks.signatureMatches(secret, "{}", sign("{}"))).toBe(true);
    expect(hooks.signatureMatches(secret, "{}", `sha256=${sign("{}")}`)).toBe(true);
    expect(hooks.signatureMatches(secret, "{}", sign("{ }"))).toBe(false);
    expect(hooks.signatureMatches(secret, "{}", null)).toBe(false);
  });
});

describe("POST /api/workflows/hooks/[token]", () => {
  it("starts a run for a signed call and answers 202 with its id", async () => {
    results.push(trigger(), [{ n: 0 }]);
    const body = JSON.stringify({ email: "a@x.ro" });
    const res = await call(body, { "x-neuralmed-signature": sign(body) });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ runId: "run-1" });
    expect(startRun).toHaveBeenCalledWith(
      expect.objectContaining({
        workflowId: WF,
        triggerKind: "webhook",
        triggerData: expect.objectContaining({ body: { email: "a@x.ro" }, query: { src: "crm" } }),
        source: { versionId: "v1" },
      }),
    );
  });

  it("refuses an unsigned call with 401", async () => {
    results.push(trigger(), [{ n: 0 }]);
    expect((await call("{}")).status).toBe(401);
    expect(startRun).not.toHaveBeenCalled();
  });

  it("lets an unsigned call through when the node does not ask for a signature", async () => {
    results.push(trigger(false), [{ n: 0 }]);
    expect((await call("plain text")).status).toBe(202);
  });

  it("answers 404 for an unknown token and 429 past 30 calls a minute", async () => {
    results.push([]);
    expect((await call("{}", {}, "x".repeat(43))).status).toBe(404);
    results.push(trigger(false), [{ n: 30 }]);
    expect((await call("{}")).status).toBe(429);
  });

  it("refuses a body over 256 KB", async () => {
    results.push(trigger(false));
    expect((await call("x".repeat(256 * 1024 + 1))).status).toBe(413);
  });
});
