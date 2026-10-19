import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createHub } from "../../services/agent-hub/hub";
import { callbackSignature, signAgentToken } from "@/lib/agent/token";

// services/agent-hub — the relay between the App and workstation agents
// (docs/cnas-agent-protocol.md §4, §6). Real sockets on an ephemeral port.

const JWT = "j".repeat(32);
const HUB = "h".repeat(32);
const DEVICE = "11111111-1111-4111-8111-111111111111";
const PRACTICE = "22222222-2222-4222-8222-222222222222";

type Call = { body: Record<string, unknown>; signature: string | null };

let hub: ReturnType<typeof createHub> | null = null;

async function start(graceMs = 0) {
  const calls: Call[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    calls.push({
      body: JSON.parse(String(init.body)),
      signature: new Headers(init.headers).get("x-nm-signature"),
    });
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  hub = createHub({ jwtSecret: JWT, hubSecret: HUB, appUrl: "https://app.test", fetchImpl, graceMs });
  await new Promise<void>((r) => hub!.server.listen(0, "127.0.0.1", r));
  const port = (hub.server.address() as AddressInfo).port;
  return { calls, base: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}/agent` };
}

function token(expInMs = 60_000, sub = DEVICE) {
  return signAgentToken({ sub, pid: PRACTICE, exp: Date.now() + expInMs }, JWT);
}

function connect(url: string, tok: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${tok}` } });
    ws.once("open", () => resolve(ws));
    ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.once("error", reject);
  });
}

const nextMessage = (ws: WebSocket) =>
  new Promise<Record<string, unknown>>((r) => ws.once("message", (d) => r(JSON.parse(String(d)))));
const closed = (ws: WebSocket) => new Promise<number>((r) => ws.once("close", (code) => r(code)));
const until = async (cond: () => boolean) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
};

function post(base: string, path: string, body: unknown, secret = HUB) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

afterEach(async () => {
  await hub?.close();
  hub = null;
});

describe("agent hub", () => {
  it("refuses an agent without a valid token", async () => {
    const { ws } = await start();
    await expect(connect(ws, "garbage")).rejects.toThrow(/401/);
    await expect(connect(ws, token(-1))).rejects.toThrow(/401/);
  });

  it("delivers a job and forwards the signed result to the App", async () => {
    const { base, ws: url, calls } = await start();
    const ws = await connect(url, token());
    ws.send(JSON.stringify({ type: "hello", agentVersion: "0.1.0" }));
    await until(() => calls.length === 1);
    expect(calls[0].body).toEqual({ deviceId: DEVICE, event: "connected", agentVersion: "0.1.0" });

    const job = { id: "job-1", kind: "inventory", payload: {} };
    const msg = nextMessage(ws);
    const res = await post(base, "/dispatch", { deviceId: DEVICE, job });
    expect(await res.json()).toEqual({ delivered: true });
    expect(await msg).toEqual({ type: "job", job });

    ws.send(JSON.stringify({ type: "result", jobId: "job-1", ok: true, result: { count: 2 } }));
    await until(() => calls.length === 2);
    const call = calls[1];
    expect(call.body).toEqual({ deviceId: DEVICE, jobId: "job-1", ok: true, result: { count: 2 } });
    expect(call.signature).toBe(callbackSignature(HUB, JSON.stringify(call.body)));
    ws.close();
  });

  it("reports an offline device and refuses dispatch without the secret", async () => {
    const { base } = await start();
    const job = { id: "j", kind: "inventory", payload: {} };
    expect((await post(base, "/dispatch", { deviceId: DEVICE, job })).status).toBe(404);
    expect((await post(base, "/dispatch", { deviceId: DEVICE, job }, "x".repeat(32))).status).toBe(401);
  });

  it("closes a revoked device with 4403", async () => {
    const { base, ws: url } = await start();
    const ws = await connect(url, token());
    const code = closed(ws);
    const res = await post(base, "/disconnect", { deviceId: DEVICE });
    expect(await res.json()).toEqual({ closed: true });
    expect(await code).toBe(4403);
  });

  it("drops an agent that stops renewing (4401), keeps one that renews", async () => {
    const { ws: url } = await start();
    const lazy = await connect(url, token(150));
    expect(await closed(lazy)).toBe(4401);

    const diligent = await connect(url, token(150));
    diligent.send(JSON.stringify({ type: "renew", token: token(60_000) }));
    await new Promise((r) => setTimeout(r, 300));
    expect(diligent.readyState).toBe(WebSocket.OPEN);
    diligent.close();
  });

  it("ignores a renewal token minted for another device", async () => {
    const { ws: url } = await start();
    const ws = await connect(url, token(150));
    ws.send(JSON.stringify({ type: "renew", token: token(60_000, "33333333-3333-4333-8333-333333333333") }));
    expect(await closed(ws)).toBe(4401);
  });

  it("keeps one socket per device: the newer replaces the older (4409)", async () => {
    const { ws: url } = await start();
    const first = await connect(url, token());
    const code = closed(first);
    const second = await connect(url, token());
    expect(await code).toBe(4409);
    expect(hub!.connections.size).toBe(1);
    second.close();
  });
});
