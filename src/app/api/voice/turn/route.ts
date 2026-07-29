import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import {
  handleVoiceUtterance,
  openVoiceCall,
} from "@/features/reception/server/voiceAgent";
import { speakableRo } from "@/lib/voice/speakable";

// Voice turn endpoint (TASK-074). The relay (services/voice-relay) is pure
// audio plumbing with no DB access — it POSTs each call event here and
// speaks the returned text. Auth: a shared bearer secret (VOICE_RELAY_SECRET,
// fail-closed when unset); constant-time compare. IDs + transcript only in
// the payload; the transcript is the caller's own words addressed to the
// clinic (patient_direct provenance downstream).

const bodySchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("start"),
    practiceId: z.uuid(),
    callSid: z.string().min(10).max(64),
    callerPhone: z.string().min(5).max(32),
  }),
  z.object({
    event: z.literal("utterance"),
    practiceId: z.uuid(),
    callSid: z.string().min(10).max(64),
    callerPhone: z.string().min(5).max(32),
    transcript: z.string().min(1).max(2000),
    seq: z.number().int().min(0),
  }),
]);

function authorized(request: NextRequest): boolean {
  const secret = process.env.VOICE_RELAY_SECRET;
  if (!secret) return false; // fail closed
  const header = request.headers.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  const input = parsed.data;
  const ctx = {
    practiceId: input.practiceId,
    callSid: input.callSid,
    callerPhone: input.callerPhone,
  };

  try {
    // speakableRo at the TTS boundary ONLY: the relay speaks these strings
    // verbatim, so times become words („nouă și treizeci") and phone numbers
    // are dictated digit by digit. The conversation record keeps the original
    // text — the transform never touches what is stored.
    if (input.event === "start") {
      const opened = await openVoiceCall(ctx);
      return NextResponse.json({
        reply: opened ? speakableRo(opened.opening) : null,
        // The relay caches this for the whole call — see turn.ts.
        voiceId: opened?.voiceId ?? null,
      });
    }
    const result = await handleVoiceUtterance(ctx, {
      transcript: input.transcript,
      seq: input.seq,
    });
    return NextResponse.json({
      reply: result.reply ? speakableRo(result.reply) : null,
      urgent: result.urgent,
    });
  } catch (err) {
    // No transcript content in logs (PHI-adjacent).
    console.error(
      `[voice] turn failed for call ${input.callSid}:`,
      err instanceof Error ? err.message : err,
    );
    return NextResponse.json({ reply: null }, { status: 200 });
  }
}
