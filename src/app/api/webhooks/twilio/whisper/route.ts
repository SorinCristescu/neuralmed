import { NextResponse, type NextRequest } from "next/server";

import { readTransferWebhook } from "@/features/voice/server/twilioWebhook";
import { transferSummary, whisperTwiml } from "@/features/voice/server/transfer";

// What the colleague hears when they pick up a transferred call, before the
// caller is bridged: "Apel transferat de la recepția automată. {summary}".
export async function POST(request: NextRequest) {
  const hook = await readTransferWebhook(request);
  if ("status" in hook) return NextResponse.json({ error: "rejected" }, { status: hook.status });
  const summary = await transferSummary(hook.practiceId, hook.conversationId).catch(() => null);
  return new NextResponse(whisperTwiml(summary), { status: 200, headers: { "Content-Type": "text/xml" } });
}
