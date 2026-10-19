import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { authenticateAgent } from "@/features/agent/server/core";
import { recordResponseForDevice } from "@/features/cnas/server/calls";

// Agent posts the raw CNAS response (docs/cnas-agent-protocol.md §10.2 step 5).

const bodySchema = z.union([
  z.object({
    httpStatus: z.number().int().min(100).max(599),
    contentType: z.string().max(200).optional(),
    body: z.string().max(3_000_000),
    durationMs: z.number().int().min(0).optional(),
    tokenRefreshed: z.boolean().optional(),
  }),
  z.object({
    transportError: z.object({ code: z.string().max(20), message: z.string().max(500).optional() }),
    durationMs: z.number().int().min(0).optional(),
  }),
]);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const device = await authenticateAgent(request.headers.get("authorization"));
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const accepted = await recordResponseForDevice(device, id, parsed.data);
  if (!accepted) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ accepted: true });
}
