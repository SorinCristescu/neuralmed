import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { requireTier } from "@/lib/auth/requireTier";
import { isDemo } from "@/lib/demo/mode";
import { demoVoiceDailyCalls } from "@/lib/demo/voiceCap";
import {
  connectStreamTwiml,
  rejectCallTwiml,
  sayDemoUnknownCallerTwiml,
  sayUnavailableTwiml,
  voiceStreamUrl,
} from "@/lib/messaging/voice";
import {
  validateTwilioSignature,
  webhookUrlFromRequest,
} from "@/lib/messaging/twilio";
import { and, eq, sql } from "drizzle-orm";

import { resolveDemoCabinetByCaller } from "@/features/demo/server/callerRouting";
import { demoSwitches, serviceEnabled } from "@/features/platform/serviceSwitches";
import { normalizePhone } from "@/features/schedule/server/appointments";
import { hashCaller } from "@/features/reception/server/telephony";
import { db1 } from "@/lib/db/tier1/client";
import { receptionSession } from "@/lib/db/tier1/schema";
import { logReceptionSession } from "@/features/reception/server/sessionLog";
import {
  resolveCabinetByNumber,
  zrmConfirmed,
} from "@/features/reception/server/telephony";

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

  // `To` is the dialled Twilio number — the only identifier Romanian
  // carriers deliver reliably on a forwarded call. A cabinet resolves only
  // while AI reception is switched on, so a provisioned-but-not-launched
  // number can never capture traffic.
  //
  // Demo deployment: one shared number for every demo cabinet, so the
  // cabinet comes from the CALLER's phone instead (docs/plans/
  // demo-receptie-vocala.md), and a daily cap bounds what prospects can spend.
  let practiceId: string;
  // Platform → Clienți «Voce» off (0103): refused before anything else, so a
  // switched-off cabinet costs nothing — not a minute, not a model call.
  if (isDemo()) {
    if (!(await demoSwitches()).voice) return twiml(rejectCallTwiml());
    const demoPracticeId = await resolveDemoCabinetByCaller(From);
    if (!demoPracticeId) return twiml(sayDemoUnknownCallerTwiml());
    const [today] = await db1
      .select({ count: sql<number>`count(*)::int` })
      .from(receptionSession)
      .where(
        and(
          eq(receptionSession.channel, "voice"),
          sql`${receptionSession.startedAt} > now() - interval '24 hours'`,
        ),
      );
    if ((today?.count ?? 0) >= demoVoiceDailyCalls()) {
      console.warn("[voice] demo daily call cap reached — refusing call");
      return twiml(sayUnavailableTwiml());
    }
    practiceId = demoPracticeId;
  } else {
    const cabinet = await resolveCabinetByNumber(normalizePhone(To));
    if (!cabinet) {
      console.error("[twilio] inbound call for unknown number");
      return NextResponse.json({ error: "unknown number" }, { status: 404 });
    }
    if (!(await serviceEnabled(cabinet.practiceId, "voice"))) return twiml(rejectCallTwiml());
    practiceId = cabinet.practiceId;
  }
  const practice = { id: practiceId };

  // ZRM GATE (Invariant #6) — patient audio is PHI and ElevenLabs may only
  // process it under Zero Retention Mode, which is Enterprise-only and
  // cannot be verified from code. FAIL CLOSED: without the explicit
  // operator assertion the caller hears the unavailable message rather than
  // having their voice sent to a non-ZRM account.
  if (!zrmConfirmed()) {
    console.error("[voice] ZRM unconfirmed — refusing to start the voice pipeline");
    await logReceptionSession({
      practiceId: practice.id,
      channel: "voice",
      fromPhone: From,
      channelRef: CallSid,
      outcome: "refused_zrm",
      ended: true,
    });
    return twiml(sayUnavailableTwiml());
  }

  // G10 call rate limit: the same number opening a sixth call within an
  // hour is a stuck redial loop or abuse — answer with the unavailable
  // message instead of burning STT/TTS/LLM budget on it. Counted from the
  // non-PHI session log (from_hash), so no number is stored here.
  const RATE_CALLS_PER_HOUR = 5;
  const [rate] = await db1
    .select({ count: sql<number>`count(*)::int` })
    .from(receptionSession)
    .where(
      and(
        eq(receptionSession.practiceId, practice.id),
        eq(receptionSession.channel, "voice"),
        eq(receptionSession.fromHash, hashCaller(From)),
        sql`${receptionSession.startedAt} > now() - interval '1 hour'`,
      ),
    );
  if ((rate?.count ?? 0) >= RATE_CALLS_PER_HOUR) {
    console.warn("[voice] call rate limit hit — refusing call");
    return twiml(sayUnavailableTwiml());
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
