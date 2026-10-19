import { NextResponse, type NextRequest } from "next/server";

import { pairRequestSchema, redeemPairingCode } from "@/features/agent/server/core";

// Agent pairing (docs/cnas-agent-protocol.md §1). Unauthenticated by design:
// the one-time code IS the credential. Unknown, used and expired codes get the
// same 410 so the endpoint can't be used to probe which codes exist.

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = pairRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const result = await redeemPairingCode(parsed.data);
  if (!result.ok) return NextResponse.json({ error: "code_invalid" }, { status: 410 });
  return NextResponse.json({
    deviceId: result.deviceId,
    practiceName: result.practiceName,
    hubUrl: result.hubUrl,
  });
}
