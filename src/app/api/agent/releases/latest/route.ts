import { NextResponse, type NextRequest } from "next/server";

import { authenticateAgent } from "@/features/agent/server/core";
import { isAgentPlatform, latestUpdateFor } from "@/features/agent/server/releases";

// Agent self-update check (docs/cnas-agent-protocol.md §9.4). Only a paired,
// active device may ask; the answer is a short-lived signed URL plus the
// release signature the agent verifies against its compiled-in key.

export async function GET(request: NextRequest) {
  const device = await authenticateAgent(request.headers.get("authorization"));
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const platform = request.nextUrl.searchParams.get("platform");
  if (!isAgentPlatform(platform)) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const release = await latestUpdateFor(platform);
  if (!release) return new NextResponse(null, { status: 204 });
  return NextResponse.json(release, { headers: { "Cache-Control": "no-store" } });
}
