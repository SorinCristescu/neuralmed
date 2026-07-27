// ElevenLabs TTS for the voice channel (TASK-073, FR-020). Synthesizes
// Romanian speech as μ-law 8kHz (Twilio's stream format — no transcoding)
// and STREAMS chunks as they arrive, so the caller hears the reply while the
// tail is still rendering (< 1.5 s/turn budget). Reuses the ELEVENLABS_* env
// the landing-voice script established; injectable fetch for tests.

import { loggingEnabled } from "@/lib/messaging/zrm";

const API_BASE = "https://api.elevenlabs.io/v1";

export function ttsConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID);
}

export type FetchLike = typeof fetch;

// Stream the synthesized reply; onChunk receives μ-law 8kHz byte chunks in
// order. Resolves when the audio is fully delivered.
export async function synthesizeUlawStream(
  text: string,
  onChunk: (chunk: Buffer) => void | Promise<void>,
  fetchFn: FetchLike = fetch,
  // Per-practice reception voice (practices.reception_voice_id). Falls back
  // to the global env voice when the practice hasn't picked one.
  voiceOverride?: string | null,
): Promise<void> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = voiceOverride || process.env.ELEVENLABS_VOICE_ID;
  if (!apiKey || !voiceId) throw new Error("ElevenLabs TTS is not configured");

  const res = await fetchFn(
    `${API_BASE}/text-to-speech/${voiceId}/stream?output_format=ulaw_8000`,
    {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        model_id: process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2",
        // Low-latency knobs: default voice settings, no style exaggeration.
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        // The reply text can name the caller and their appointment, so the
        // same zero-retention rule applies as to the inbound audio.
        enable_logging: loggingEnabled(),
      }),
    },
  );
  if (!res.ok || !res.body) {
    // Status only — never echo the body (may carry account details).
    throw new Error(`[tts] synthesis failed: HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.length > 0) await onChunk(Buffer.from(value));
  }
}

// Browser-playback synthesis (TASK-104, assistant spoken answers): mp3 for
// an <audio> element, with a per-member voice override. Same status-only
// error discipline; injectable fetch.
export async function synthesizeMp3(
  text: string,
  opts: { voiceId?: string | null } = {},
  fetchFn: FetchLike = fetch,
): Promise<Buffer> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = opts.voiceId || process.env.ELEVENLABS_VOICE_ID;
  if (!apiKey || !voiceId) throw new Error("ElevenLabs TTS is not configured");
  const res = await fetchFn(
    `${API_BASE}/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        model_id: process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2",
      }),
    },
  );
  if (!res.ok) throw new Error(`[tts] synthesis failed: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// Twilio media frames carry base64 μ-law; 20 ms @ 8kHz = 160 bytes is the
// canonical frame size. Split arbitrary TTS chunks into wire-sized frames
// (the last partial frame is flushed as-is).
export function frameUlaw(buffer: Buffer, frameBytes = 160): Buffer[] {
  const frames: Buffer[] = [];
  for (let i = 0; i < buffer.length; i += frameBytes) {
    frames.push(buffer.subarray(i, Math.min(i + frameBytes, buffer.length)));
  }
  return frames;
}
