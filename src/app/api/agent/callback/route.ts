import { NextResponse, type NextRequest } from "next/server";

import { callbackSchema, handleHubCallback } from "@/features/agent/server/core";
import { verifyCallbackSignature } from "@/lib/agent/token";

// Hub → App (docs/cnas-agent-protocol.md §6): job results and presence.
// HMAC over the raw body with AGENT_HUB_SECRET; fails closed when unset.

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyCallbackSignature(process.env.AGENT_HUB_SECRET, raw, request.headers.get("x-nm-signature"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const parsed = callbackSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const outcome = await handleHubCallback(parsed.data);
  return NextResponse.json(outcome, { status: outcome.ok ? 200 : 409 });
}
