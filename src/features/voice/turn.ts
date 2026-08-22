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

export type VoiceTurnFn = (
  transcript: string,
  ctx: VoiceTurnContext,
) => Promise<string | null>; // null → say nothing this turn

export const echoTurn: VoiceTurnFn = async (transcript) =>
  `Ați spus: ${transcript}`;

function turnConfig(): { url: string; secret: string } | null {
  const base = process.env.VOICE_TURN_URL ?? process.env.APP_URL;
  const secret = process.env.VOICE_RELAY_SECRET;
  if (!base || !secret) return null;
  return { url: `${base.replace(/\/$/, "")}/api/voice/turn`, secret };
}

async function post(
  cfg: { url: string; secret: string },
  body: Record<string, unknown>,
): Promise<{ reply: string | null; voiceId: string | null }> {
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
  };
  return { reply: data.reply ?? null, voiceId: data.voiceId ?? null };
}

// Per-call sequence counters (utterance idempotency keys server-side).
const seqByCall = new Map<string, number>();

export const agentTurn: VoiceTurnFn = async (transcript, ctx) => {
  const cfg = turnConfig();
  if (!cfg) return echoTurn(transcript, ctx);
  const seq = (seqByCall.get(ctx.callSid) ?? 0) + 1;
  seqByCall.set(ctx.callSid, seq);
  const { reply } = await post(cfg, {
    event: "utterance",
    ...ctx,
    transcript,
    seq,
  });
  return reply;
};

// Call start → the mandatory self-identification opening line, plus the
// practice's reception voice so every turn of this call is spoken in it.
// The relay has no DB access, so the voice can only come from here.
export async function openingTurn(
  ctx: VoiceTurnContext,
): Promise<{ reply: string | null; voiceId: string | null }> {
  const cfg = turnConfig();
  if (!cfg) return { reply: null, voiceId: null }; // echo mode has no greeting
  seqByCall.set(ctx.callSid, 0);
  return post(cfg, { event: "start", ...ctx });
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
