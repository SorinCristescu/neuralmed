import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { WebSocketServer, type WebSocket } from "ws";

import {
  bearerMatches,
  callbackSignature,
  verifyAgentToken,
  type AgentTokenClaims,
} from "../../src/lib/agent/token";

// Agent hub (docs/cnas-agent-protocol.md §4, §6). Routes jobs from the App to
// connected workstation agents and results back. No database, no secrets of
// its own beyond the two shared ones, no job state: if the hub restarts, the
// agents reconnect and the App's pending jobs simply time out.
//
// What it guarantees:
//   - only a device holding a fresh App-issued token can connect, and it is
//     dropped (4401) if it stops renewing;
//   - one socket per device; a newer one replaces the older (4409);
//   - only the App (bearer secret) can dispatch or disconnect;
//   - every result it forwards is signed for the App (HMAC);
//   - it never inspects or logs job payloads or results.

export type HubOptions = {
  jwtSecret: string;
  hubSecret: string;
  /** App base URL, e.g. https://app.neuralmed.ro */
  appUrl: string;
  fetchImpl?: typeof fetch;
  /** How long past token expiry before 4401. Default 0. */
  graceMs?: number;
  now?: () => number;
};

type Conn = { ws: WebSocket; claims: AgentTokenClaims; timer: NodeJS.Timeout };

const MAX_BODY = 256 * 1024;

export function createHub(opts: HubOptions): { server: Server; connections: Map<string, Conn>; close: () => Promise<void> } {
  const now = opts.now ?? Date.now;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const connections = new Map<string, Conn>();

  async function tellApp(body: Record<string, unknown>) {
    const raw = JSON.stringify(body);
    try {
      const res = await fetchImpl(`${opts.appUrl.replace(/\/+$/, "")}/api/agent/callback`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-NM-Signature": callbackSignature(opts.hubSecret, raw),
        },
        body: raw,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok && res.status !== 409) console.warn(`[agent-hub] callback HTTP ${res.status}`);
    } catch (err) {
      console.error("[agent-hub] callback failed:", err instanceof Error ? err.message : err);
    }
  }

  function armExpiry(conn: Conn) {
    clearTimeout(conn.timer);
    const wait = Math.max(0, conn.claims.exp - now() + (opts.graceMs ?? 0));
    conn.timer = setTimeout(() => conn.ws.close(4401, "token expired"), wait);
  }

  const server = createServer((req, res) => {
    void handleHttp(req, res);
  });

  async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) return null;
      chunks.push(chunk as Buffer);
    }
    try {
      const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return v && typeof v === "object" ? v : null;
    } catch {
      return null;
    }
  }

  function send(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }

  async function handleHttp(req: IncomingMessage, res: ServerResponse) {
    if (req.method === "GET" && req.url === "/healthz") {
      return send(res, 200, { ok: true, agents: connections.size });
    }
    if (req.method !== "POST" || (req.url !== "/dispatch" && req.url !== "/disconnect")) {
      return send(res, 404, { error: "not_found" });
    }
    if (!bearerMatches(req.headers.authorization, opts.hubSecret)) {
      return send(res, 401, { error: "unauthorized" });
    }
    const body = await readJson(req);
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId : null;
    if (!body || !deviceId) return send(res, 400, { error: "invalid_request" });
    const conn = connections.get(deviceId);

    if (req.url === "/disconnect") {
      if (conn) conn.ws.close(4403, "device revoked");
      return send(res, 200, { closed: Boolean(conn) });
    }

    const job = body.job as { id?: unknown; kind?: unknown } | undefined;
    if (!job || typeof job.id !== "string" || typeof job.kind !== "string") {
      return send(res, 400, { error: "invalid_request" });
    }
    if (!conn || conn.ws.readyState !== conn.ws.OPEN) return send(res, 404, { delivered: false });
    conn.ws.send(JSON.stringify({ type: "job", job }));
    return send(res, 200, { delivered: true });
  }

  const wss = new WebSocketServer({
    server,
    path: "/agent",
    maxPayload: MAX_BODY,
    verifyClient: ({ req }, done) => {
      const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
      const claims = verifyAgentToken(token, opts.jwtSecret, now());
      if (!claims) return done(false, 401, "Unauthorized");
      (req as IncomingMessage & { claims?: AgentTokenClaims }).claims = claims;
      done(true);
    },
  });

  wss.on("connection", (ws, req) => {
    const claims = (req as IncomingMessage & { claims: AgentTokenClaims }).claims;
    const deviceId = claims.sub;
    const previous = connections.get(deviceId);
    if (previous) {
      clearTimeout(previous.timer);
      connections.delete(deviceId);
      previous.ws.close(4409, "replaced");
    }
    const conn: Conn = { ws, claims, timer: setTimeout(() => undefined, 0) };
    connections.set(deviceId, conn);
    armExpiry(conn);
    let agentVersion: string | undefined;

    ws.on("message", (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (msg.type === "hello") {
        agentVersion = typeof msg.agentVersion === "string" ? msg.agentVersion.slice(0, 32) : undefined;
        const licenceSet = typeof msg.licenceSet === "boolean" ? msg.licenceSet : undefined;
        void tellApp({
          deviceId,
          event: "connected",
          ...(agentVersion ? { agentVersion } : {}),
          ...(licenceSet !== undefined ? { licenceSet } : {}),
        });
      } else if (msg.type === "renew") {
        const next = verifyAgentToken(String(msg.token ?? ""), opts.jwtSecret, now());
        // A token for another device or practice is not a renewal.
        if (next && next.sub === deviceId && next.pid === claims.pid) {
          conn.claims = next;
          armExpiry(conn);
        }
      } else if (msg.type === "result" && typeof msg.jobId === "string") {
        void tellApp({
          deviceId,
          jobId: msg.jobId,
          ok: msg.ok === true,
          ...(msg.result && typeof msg.result === "object" ? { result: msg.result } : {}),
          ...(msg.error && typeof msg.error === "object" ? { error: msg.error } : {}),
        });
      }
    });

    ws.on("close", () => {
      clearTimeout(conn.timer);
      if (connections.get(deviceId) === conn) {
        connections.delete(deviceId);
        void tellApp({ deviceId, event: "disconnected" });
      }
    });
    ws.on("error", (err) => console.error("[agent-hub] ws error:", err.message));
  });

  return {
    server,
    connections,
    close: () =>
      new Promise<void>((resolve) => {
        for (const c of connections.values()) {
          clearTimeout(c.timer);
          c.ws.terminate();
        }
        wss.close(() => server.close(() => resolve()));
      }),
  };
}
