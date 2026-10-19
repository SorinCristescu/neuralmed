import { NextResponse, type NextRequest } from "next/server";

import { issueSessionToken, sessionRequestSchema } from "@/features/agent/server/core";

// Agent session token (docs/cnas-agent-protocol.md §2): the device signs a
// fresh timestamp with its Ed25519 key and gets a 90-second token. A revoked
// device gets 401 here, which is what bounds revocation to 90 s even when the
// hub's disconnect call fails (§8).

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = sessionRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const session = await issueSessionToken(parsed.data);
  if (!session.ok) {
    return NextResponse.json(
      session.error === "clock_skew"
        ? { error: "clock_skew", serverTime: session.serverTime }
        : { error: "unauthorized" },
      { status: 401 },
    );
  }
  return NextResponse.json({
    token: session.token,
    expiresAt: session.expiresAt,
    hubUrl: session.hubUrl,
  });
}
