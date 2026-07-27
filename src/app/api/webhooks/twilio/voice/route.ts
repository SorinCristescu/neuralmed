import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { requireTier } from "@/lib/auth/requireTier";
import {
  connectStreamTwiml,
  sayUnavailableTwiml,
  voiceStreamUrl,
} from "@/lib/messaging/voice";
import {
  validateTwilioSignature,
  webhookUrlFromRequest,
} from "@/lib/messaging/twilio";
import { normalizePhone } from "@/features/schedule/server/appointments";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Inbound voice-call webhook (TASK-072, FR-020, PRD § API surface). The
// carrier's no-answer forwarding lands unanswered practice calls on the
// practice's Twilio number; Twilio POSTs here. Auth is the same Twilio
// signature check as WhatsApp — validated before anything touches the DB,
// fail-closed without the auth token. The practice resolves from `To` (its
// Twilio number = practices.reception_phone, one number per practice for
// both channels). Premium-gated (FR-020 is the premium feature) and
// grace-read-only-aware via requireTier.
//
// The answer is TwiML: <Connect><Stream> to the voice-relay WS (architecture
// note in src/lib/messaging/voice.ts) with practice/call parameters. Relay
// unconfigured or the practice not premium → a fixed RO unavailable message,
// never a dropped call. No PHI is logged here.

const paramsSchema = z.object({
  CallSid: z.string().regex(/^CA[0-9a-zA-Z]{32}$/),
  From: z.string().min(1),
  To: z.string().min(1),
});

const twiml = (xml: string) =>
  new NextResponse(xml, { status: 200, headers: { "Content-Type": "text/xml" } });

export async function POST(request: NextRequest) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) {
    console.error("[twilio] TWILIO_AUTH_TOKEN unset — rejecting voice webhook");
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "bad body" }, { status: 400 });
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") params[key] = value;
  }

  const signature = request.headers.get("x-twilio-signature");
  if (
    !signature ||
    !validateTwilioSignature({
      url: webhookUrlFromRequest(request),
      params,
      signature,
      authToken,
    })
  ) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid params" }, { status: 400 });
  }
  const { CallSid, From, To } = parsed.data;

  // Only an ACTIVE reception number resolves a practice: a number typed in
  // onboarding but not yet provisioned in Twilio must never capture inbound
  // traffic, or a typo could shadow another practice's real number.
  const practice = await db1.query.practices.findFirst({
    where: and(
      eq(practices.receptionPhone, normalizePhone(To)),
      eq(practices.receptionPhoneActive, true),
    ),
    columns: { id: true },
  });
  if (!practice) {
    console.error("[twilio] inbound call for unknown number");
    return NextResponse.json({ error: "unknown number" }, { status: 404 });
  }

  // Premium gate (FR-020) — also covers read-only grace (AI off).
  const gate = await requireTier(practice.id, "premium");
  const streamUrl = voiceStreamUrl();
  if (!gate.ok || !streamUrl) {
    return twiml(sayUnavailableTwiml());
  }

  return twiml(
    connectStreamTwiml({
      streamUrl,
      practiceId: practice.id,
      callSid: CallSid,
      callerPhone: normalizePhone(From),
    }),
  );
}
