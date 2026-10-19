import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { authenticateAgent } from "@/features/agent/server/core";
import { fetchRequestForDevice } from "@/features/cnas/server/calls";

// Agent fetches a CNAS request (docs/cnas-agent-protocol.md §10.2 step 1).
// Patient data travels only here, over the agent's own TLS session, never
// through the hub. 404 for unknown, foreign, already-fetched or expired.

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const device = await authenticateAgent(request.headers.get("authorization"));
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const req = await fetchRequestForDevice(device, id);
  if (!req) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(req, { headers: { "Cache-Control": "no-store" } });
}
