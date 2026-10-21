// Voice turn seam (TASK-073/074). The relay calls this with each recognized
// utterance; the reply text goes to TTS. In production the turn runs in the
// Next app (/api/voice/turn — the relay holds no DB access, only
// VOICE_TURN_URL + VOICE_RELAY_SECRET); without that config the echo
// prototype answers, which keeps the audio loop testable end-to-end.

export type VoiceTurnContext = {
  practiceId: string;
  callSid: string;
  callerPhone: string;
};

/** What to say, and what to do once it has been heard. */
export type VoiceTurnReply = {
  reply: string | null; // null → say nothing this turn
  hangup?: boolean; // end the call after the reply
  transfer?: boolean; // hand the call to a person after the reply
};

export type VoiceTurnFn = (transcript: string, ctx: VoiceTurnContext) => Promise<VoiceTurnReply>;

export const echoTurn: VoiceTurnFn = async (transcript) => ({ reply: `Ați spus: ${transcript}` });

function turnConfig(): { url: string; secret: string } | null {
  const base = process.env.VOICE_TURN_URL ?? process.env.APP_URL;
  const secret = process.env.VOICE_RELAY_SECRET;
  if (!base || !secret) return null;
  return { url: `${base.replace(/\/$/, "")}/api/voice/turn`, secret };
}

async function post(
  cfg: { url: string; secret: string },
  body: Record<string, unknown>,
): Promise<{ reply: string | null; voiceId: string | null; hangup: boolean; transfer: boolean }> {
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`voice turn HTTP ${res.status}`);
  const data = (await res.json()) as {
    reply?: string | null;
    voiceId?: string | null;
    hangup?: boolean;
    transfer?: boolean;
  };
  return {
    reply: data.reply ?? null,
    voiceId: data.voiceId ?? null,
    hangup: data.hangup === true,
    transfer: data.transfer === true,
  };
}

// Per-call sequence counters (utterance idempotency keys server-side).
const seqByCall = new Map<string, number>();

export const agentTurn: VoiceTurnFn = async (transcript, ctx) => {
  const cfg = turnConfig();
  if (!cfg) return echoTurn(transcript, ctx);
  const seq = (seqByCall.get(ctx.callSid) ?? 0) + 1;
  seqByCall.set(ctx.callSid, seq);
  const { reply, hangup, transfer } = await post(cfg, {
    event: "utterance",
    ...ctx,
    transcript,
    seq,
  });
  return { reply, hangup, transfer };
};

// Call start → the mandatory self-identification opening line, plus the
// practice's reception voice so every turn of this call is spoken in it.
// The relay has no DB access, so the voice can only come from here.
export async function openingTurn(
  ctx: VoiceTurnContext,
  opts: { resume?: boolean } = {},
): Promise<{ reply: string | null; voiceId: string | null }> {
  const cfg = turnConfig();
  if (!cfg) return { reply: null, voiceId: null }; // echo mode has no greeting
  // A resumed call keeps counting utterances (idempotency keys stay unique).
  if (!opts.resume || !seqByCall.has(ctx.callSid)) seqByCall.set(ctx.callSid, opts.resume ? 1000 : 0);
  const { reply, voiceId } = await post(cfg, { event: "start", ...ctx, resume: opts.resume === true });
  return { reply, voiceId };
}

// The caller cut a reply short: tell the app which words were heard, so the
// conversation record (and the next turn's model) shows only those.
export async function reportInterrupted(ctx: VoiceTurnContext, heard: string): Promise<void> {
  const cfg = turnConfig();
  if (!cfg) return;
  await post(cfg, { event: "interrupted", ...ctx, heard });
}

// The transfer line has been heard: ask the app to redirect the live call to
// the transfer number. Twilio then ends this media stream by itself.
export async function transferCall(ctx: VoiceTurnContext): Promise<void> {
  const cfg = turnConfig();
  if (!cfg) return;
  await post(cfg, { event: "transfer", ...ctx });
}

// Call end: drop the seq counter and tell the app so the session row gets
// closed (ended_at + abandoned-if-no-outcome). Fire-and-forget — the socket
// is already gone, there is nobody left to speak to.
export function endCall(ctx: VoiceTurnContext): void {
  seqByCall.delete(ctx.callSid);
  const cfg = turnConfig();
  if (!cfg) return;
  void post(cfg, { event: "end", ...ctx }).catch(() => undefined);
}
