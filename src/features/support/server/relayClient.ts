import "server-only";

import type { RelayIdentity } from "@/features/support/server/viewer";

// The demo's side of the Suport relay (#228): every call goes to production's
// /api/support/relay with the shared secret. Production decides who the
// visitor is from the Clerk user; the demo only says which user it is.
// null = production did not answer (the caller shows «try again»).

function mainAppUrl(): string | null {
  const url = (process.env.MAIN_APP_URL ?? process.env.NEXT_PUBLIC_MAIN_APP_URL)?.trim().replace(/\/+$/, "");
  return url && /^https?:\/\//.test(url) ? url : null;
}

export async function relayCall<T>(identity: RelayIdentity, body: Record<string, unknown>): Promise<T | null> {
  const base = mainAppUrl();
  const secret = process.env.SUPPORT_RELAY_SECRET;
  if (!base || !secret) {
    console.error("[support/relay] MAIN_APP_URL or SUPPORT_RELAY_SECRET is not set");
    return null;
  }
  try {
    const res = await fetch(`${base}/api/support/relay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, ...identity }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.error("[support/relay] production answered", res.status);
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.error("[support/relay] call failed:", err instanceof Error ? err.message : err);
    return null;
  }
}
