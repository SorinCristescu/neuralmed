import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import {
  closeVoiceCall,
  handleVoiceUtterance,
  markLastReplyInterrupted,
  openVoiceCall,
} from "@/features/reception/server/voiceAgent";
import { startTransfer } from "@/features/voice/server/transfer";
import { speakablePhoneRo } from "@/lib/voice/speakable";
import { recordVoiceUsage } from "@/lib/voice/usage";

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
    // Back from a transfer nobody answered: no new greeting.
    resume: z.boolean().optional(),
  }),
  z.object({
    // The caller talked over the last reply: keep only the words heard.
    event: z.literal("interrupted"),
    practiceId: z.uuid(),
    callSid: z.string().min(10).max(64),
    callerPhone: z.string().min(5).max(32),
    heard: z.string().max(4000),
  }),
  z.object({
    // The relay finished speaking "Vă fac legătura…": hand the call over.
    event: z.literal("transfer"),
    practiceId: z.uuid(),
    callSid: z.string().min(10).max(64),
    callerPhone: z.string().min(5).max(32),
  }),
  z.object({
    event: z.literal("end"),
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

// TTS accounting for the reception stream. Metered HERE rather than at the
// synthesis call because the relay has no DB access — this endpoint is the
// last point that knows both the practice and the text about to be spoken.
// Slight over-count by design: a reply superseded by barge-in is billed here
// but only partially synthesized. Erring high is the right direction for a
// budget signal.
async function meterReply(practiceId: string, reply: string | null) {
  if (!reply) return;
  await recordVoiceUsage({
    practiceId,
    kind: "tts",
    model: process.env.ELEVENLABS_TTS_MODEL_REALTIME ?? "eleven_flash_v2_5",
    characters: reply.length,
  });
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
    // speakablePhoneRo at the TTS boundary ONLY: the relay speaks these strings
    // verbatim and the phone voice reads no digits, so every number becomes
    // words („nouă și treizeci", „ora treisprezece") and phone numbers are
    // dictated digit by digit. The conversation record keeps the original
    // text — the transform never touches what is stored.
    if (input.event === "start") {
      const opened = await openVoiceCall(ctx, { resume: input.resume === true });
      const reply = opened ? speakablePhoneRo(opened.opening) : null;
      await meterReply(input.practiceId, reply);
      return NextResponse.json({
        reply,
        // The relay caches this for the whole call — see turn.ts.
        voiceId: opened?.voiceId ?? null,
      });
    }
    if (input.event === "interrupted") {
      await markLastReplyInterrupted(ctx, input.heard);
      return NextResponse.json({ reply: null });
    }
    if (input.event === "transfer") {
      const res = await startTransfer(ctx);
      if (!res.ok) console.error(`[voice] transfer failed for call ${input.callSid}: ${res.reason}`);
      return NextResponse.json({ reply: null, transferred: res.ok });
    }
    if (input.event === "end") {
      // Close the session row: ended_at, and 'abandoned' if no outcome was
      // ever reached. Nothing is spoken — the caller already hung up.
      await closeVoiceCall(ctx);
      return NextResponse.json({ reply: null });
    }
    const result = await handleVoiceUtterance(ctx, {
      transcript: input.transcript,
      seq: input.seq,
    });
    const reply = result.reply ? speakablePhoneRo(result.reply) : null;
    await meterReply(input.practiceId, reply);
    return NextResponse.json({
      reply,
      urgent: result.urgent,
      // After the reply has played, the relay hangs up or hands the call over.
      hangup: result.action?.type === "hangup",
      transfer: result.action?.type === "transfer",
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
