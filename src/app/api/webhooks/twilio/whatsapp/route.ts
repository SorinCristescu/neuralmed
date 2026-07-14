import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { recordInboundWhatsAppMessage } from "@/features/reception/server/conversation";
import {
  EMERGENCY_RESPONSE_RO,
  triageMessage,
} from "@/features/reception/triage";
import { normalizePhone } from "@/features/schedule/server/appointments";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import {
  validateTwilioSignature,
  webhookUrlFromRequest,
} from "@/lib/messaging/twilio";

// Inbound WhatsApp webhook (TASK-049, PRD § API surface). Auth: Twilio
// request signature over the public URL + form params — validated before
// anything touches the DB, fail-closed when the auth token is unset. The
// practice is resolved from the `To` sender (tier1.practices.whatsapp_number
// — per-practice Twilio numbers, PRD Open Question 6); the message is then
// appended to its tier2 conversation thread, MessageSid-idempotent.
//
// Triage (TASK-050, FR-017) runs on EVERY inbound before anything else may
// consult an LLM: a deterministic keyword match freezes the conversation for
// the bot and replies with the templated 112 redirect — atomically with the
// message append. Non-urgent messages get an empty TwiML <Response/> (no
// auto-reply until the TASK-051 reception agent).
// Message bodies are PHI: they are never logged here, only stored in tier2.

const paramsSchema = z.object({
  MessageSid: z.string().regex(/^(SM|MM)[0-9a-zA-Z]{32}$/),
  From: z.string().startsWith("whatsapp:"),
  To: z.string().startsWith("whatsapp:"),
  Body: z.string().default(""), // empty for media-only messages (media ignored for now)
});

// `message` must stay XML-safe (no & < >) — the only caller passes the
// fixed EMERGENCY_RESPONSE_RO template, never user input.
function twiml(message?: string) {
  const inner = message ? `<Message>${message}</Message>` : "";
  return new NextResponse(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`,
    { status: 200, headers: { "Content-Type": "text/xml" } },
  );
}

export async function POST(request: NextRequest) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) {
    console.error("[twilio] TWILIO_AUTH_TOKEN unset — rejecting webhook");
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  // Twilio posts application/x-www-form-urlencoded; the signature covers
  // EVERY param, so collect them all, not just the ones we parse.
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
  const { MessageSid, From, To, Body } = parsed.data;

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.whatsappNumber, normalizePhone(To.slice("whatsapp:".length))),
    columns: { id: true, settings: true },
  });
  if (!practice) {
    // Signed by our account but sent to a number no practice owns — a
    // config error the founder should see in the Twilio debugger.
    console.error("[twilio] inbound WhatsApp for unknown sender number");
    return NextResponse.json({ error: "unknown number" }, { status: 404 });
  }

  // Deterministic triage BEFORE anything else (FR-017) — per-practice
  // keyword extensions come from practice settings (additions only; the
  // seeded list is the floor).
  const settings = practice.settings as { triageKeywords?: unknown } | null;
  const extraKeywords = Array.isArray(settings?.triageKeywords)
    ? settings.triageKeywords.filter((k): k is string => typeof k === "string")
    : [];
  const triage = triageMessage(Body, extraKeywords);

  // Throwing here is fine: Twilio retries on 5xx and the write is
  // SID-idempotent, so a retry can never double-record.
  await recordInboundWhatsAppMessage({
    practiceId: practice.id,
    patientPhone: normalizePhone(From.slice("whatsapp:".length)),
    body: Body,
    twilioSid: MessageSid,
    triage: triage.urgent
      ? { matched: triage.matched, reply: EMERGENCY_RESPONSE_RO }
      : undefined,
  });

  // The 112 redirect is returned even on a duplicate SID: if Twilio is
  // retrying, the previous response may never have reached it — a repeated
  // emergency redirect is harmless, a missing one is not.
  return twiml(triage.urgent ? EMERGENCY_RESPONSE_RO : undefined);
}
