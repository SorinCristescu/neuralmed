import "server-only";

// App → hub calls (docs/cnas-agent-protocol.md §6). The hub is an always-on
// WebSocket relay (services/agent-hub); serverless Next can't hold the agent
// sockets itself, same reason as services/voice-relay.
//
// Env:
//   AGENT_HUB_URL     https://neuralmed-agent-hub.fly.dev  (no trailing slash)
//   AGENT_HUB_SECRET  shared bearer + callback HMAC secret
// Unset → every dispatch reports "offline"; pairing and inventory still work.

export type AgentJobMessage = { id: string; kind: string; payload: Record<string, unknown> };

function hubBase(): string | null {
  const url = process.env.AGENT_HUB_URL?.replace(/\/+$/, "");
  return url && process.env.AGENT_HUB_SECRET ? url : null;
}

/** The WebSocket URL the agent dials (§1, §2). */
export function agentHubWsUrl(): string {
  const base = process.env.AGENT_HUB_URL?.replace(/\/+$/, "") ?? "";
  return base ? `${base.replace(/^http/, "ws")}/agent` : "";
}

async function post(path: string, body: unknown): Promise<Response | null> {
  const base = hubBase();
  if (!base) return null;
  try {
    return await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.AGENT_HUB_SECRET}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (err) {
    console.error("[agent-hub] request failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** true when the device is connected and the hub handed it the job. */
export async function dispatchToAgent(deviceId: string, job: AgentJobMessage): Promise<boolean> {
  const res = await post("/dispatch", { deviceId, job });
  return Boolean(res?.ok);
}

/** Close the device's socket now (revocation). Best effort: §8. */
export async function disconnectAgent(deviceId: string): Promise<boolean> {
  const res = await post("/disconnect", { deviceId });
  return Boolean(res?.ok);
}
