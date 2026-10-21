import { NextResponse, type NextRequest } from "next/server";

import { normalizePhone } from "@/features/schedule/server/appointments";
import { clearPendingTransfer } from "@/features/voice/server/transfer";
import { readTransferWebhook } from "@/features/voice/server/twilioWebhook";
import { connectStreamTwiml, sayUnavailableTwiml, voiceStreamUrl } from "@/lib/messaging/voice";

// The <Dial> of a live transfer finished. Answered → the call is over when
// either side hangs up. Not answered (no-answer, busy, failed, canceled) →
// the caller goes back to the receptionist (resume: no new greeting), which
// offers to take a message for a call-back.

const twiml = (xml: string) => new NextResponse(xml, { status: 200, headers: { "Content-Type": "text/xml" } });

export async function POST(request: NextRequest) {
  const hook = await readTransferWebhook(request);
  if ("status" in hook) return NextResponse.json({ error: "rejected" }, { status: hook.status });
  const { params, practiceId, conversationId } = hook;
  await clearPendingTransfer(practiceId, conversationId).catch(() => undefined);

  if (params.DialCallStatus === "completed" || params.DialCallStatus === "answered") {
    return twiml(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
  }
  const streamUrl = voiceStreamUrl();
  if (!streamUrl || !params.CallSid || !params.From) return twiml(sayUnavailableTwiml());
  return twiml(
    connectStreamTwiml({
      streamUrl,
      practiceId,
      callSid: params.CallSid,
      callerPhone: normalizePhone(params.From),
      resume: true,
    }),
  );
}
