import { beforeEach, describe, expect, it, vi } from "vitest";

import { createNodeContext, NodeError, type NodeDef } from "@/features/workflows/registry";
import type { Item } from "@/features/workflows/types";

// Phase B send nodes: Cerere HTTP, Mesaj Slack, Trimite acces demo. Test
// runs never leave the platform; live runs read keys from Conexiuni and
// never copy a secret or an access link into the run output.

const issueDemoAccess = vi.hoisted(() => vi.fn());
const resolveSecret = vi.hoisted(() => vi.fn());
const safeFetch = vi.hoisted(() => vi.fn());
vi.mock("@/features/demo/server/access", () => ({ issueDemoAccess }));
vi.mock("@/features/workflows/server/credentials", () => ({ resolveSecret }));
vi.mock("@/lib/net/safe-fetch", async (orig) => ({ ...(await orig<object>()), safeFetch }));

const { NODES } = await import("@/features/workflows/nodes");
const { SafeFetchError } = await import("@/lib/net/safe-fetch");

function run(type: string, params: Record<string, unknown>, items: Item[], mode: "live" | "test" = "live") {
  const def = NODES.find((n) => n.type === type) as NodeDef<unknown>;
  const ctx = createNodeContext({
    mode,
    runId: "r",
    workflowId: "w",
    trigger: {},
    nodes: {},
    now: new Date("2026-10-21T08:00:00Z"),
    def,
    node: { id: "n", type, name: "Pas", params, position: { x: 0, y: 0 } },
  });
  return def.execute(ctx, items, { main: items });
}

const REQ = "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f";
const CRED = "1b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f";

beforeEach(() => vi.clearAllMocks());

describe("Trimite acces demo", () => {
  it("issues the access for the request on the item, and records what happened without the link", async () => {
    issueDemoAccess.mockResolvedValue({
      ok: true,
      kind: "new",
      link: "https://app.test/demo/acces/secret",
      expiresAt: "2026-11-04T08:00:00.000Z",
      emailed: true,
      email: { subject: "s", text: "t" },
    });
    const out = await run("demo.access", { requestId: "{{ $json.id }}" }, [{ id: REQ, email: "a@x.ro" }]);
    expect(issueDemoAccess).toHaveBeenCalledWith(REQ);
    expect(out.main[0].demoAccess).toEqual({ ok: true, kind: "new", emailed: true, expiresAt: "2026-11-04T08:00:00.000Z" });
    expect(JSON.stringify(out)).not.toContain("secret");
  });

  it("reports a refusal (the 2-in-90-days cap) as data, not as a failure", async () => {
    issueDemoAccess.mockResolvedValue({ ok: false, message: "Adresa a primit deja 2 accesuri." });
    const out = await run("demo.access", { requestId: REQ }, [{ id: REQ }]);
    expect(out.main[0].demoAccess).toEqual({ ok: false, emailed: false, message: "Adresa a primit deja 2 accesuri." });
  });

  it("only simulates in a test run", async () => {
    const out = await run("demo.access", { requestId: REQ }, [{ id: REQ }], "test");
    expect(issueDemoAccess).not.toHaveBeenCalled();
    expect(out.main[0].demoAccess).toMatchObject({ simulated: true });
  });
});

describe("Cerere HTTP", () => {
  it("adds the stored key as a header and parses a JSON answer", async () => {
    resolveSecret.mockResolvedValue({ header: "X-Api-Key", value: "k-123" });
    safeFetch.mockResolvedValue({ status: 200, headers: {}, body: '{"ok":1}', truncated: false });
    const out = await run("http.request", { method: "POST", url: "https://api.test/x", body: '{"a":1}', credential: CRED }, [{}]);
    expect(safeFetch).toHaveBeenCalledWith("https://api.test/x", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": "k-123" },
      body: '{"a":1}',
    });
    expect(out.main[0].http).toEqual({ status: 200, ok: true, body: { ok: 1 }, truncated: false });
    expect(JSON.stringify(out)).not.toContain("k-123");
  });

  it("turns a refused address into a step error the author can fix", async () => {
    safeFetch.mockRejectedValue(new SafeFetchError("internal.test este o adresă internă; nu poate fi apelată."));
    await expect(run("http.request", { url: "https://internal.test" }, [{}])).rejects.toBeInstanceOf(NodeError);
  });

  it("never calls out in a test run", async () => {
    await run("http.request", { url: "https://api.test" }, [{}], "test");
    expect(safeFetch).not.toHaveBeenCalled();
    expect(resolveSecret).not.toHaveBeenCalled();
  });
});

describe("Mesaj Slack", () => {
  it("posts once for all items through the stored webhook", async () => {
    resolveSecret.mockResolvedValue({ url: "https://hooks.slack.com/services/T/B/x" });
    safeFetch.mockResolvedValue({ status: 200, headers: {}, body: "ok", truncated: false });
    const out = await run("slack.message", { credential: CRED, text: "Cerere nouă" }, [{}, {}]);
    expect(safeFetch).toHaveBeenCalledTimes(1);
    expect(out.main).toHaveLength(2);
  });
});
