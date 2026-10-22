import { NextResponse } from "next/server";

import { readDemoSwitches } from "@/features/platform/serviceSwitches";
import { isDemo } from "@/lib/demo/mode";

// The demo deployment's Voce / WhatsApp switches (0103), served by PRODUCTION
// to the demo, which has its own database and cannot read the platform's.
// Two booleans, nothing else: public on purpose, read-only, never cached.

export const dynamic = "force-dynamic";

export async function GET() {
  // The demo has no such row of its own; it asks production.
  if (isDemo()) return NextResponse.json({ error: "not here" }, { status: 404 });
  const switches = await readDemoSwitches();
  return NextResponse.json(switches, { headers: { "Cache-Control": "no-store" } });
}
