import { NextResponse, type NextRequest } from "next/server";

import {
  authenticateAgent,
  inventoryRequestSchema,
  replaceInventory,
} from "@/features/agent/server/core";

// Certificate inventory (docs/cnas-agent-protocol.md §3): public X.509 data
// only. Replaces the device's previous list.

export async function POST(request: NextRequest) {
  const device = await authenticateAgent(request.headers.get("authorization"));
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  const parsed = inventoryRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  return NextResponse.json(await replaceInventory(device, parsed.data));
}
