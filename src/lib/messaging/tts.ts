// ElevenLabs TTS for the voice channel (TASK-073, FR-020). Synthesizes
// Romanian speech as μ-law 8kHz (Twilio's stream format — no transcoding)
// and STREAMS chunks as they arrive, so the caller hears the reply while the
// tail is still rendering (< 1.5 s/turn budget). Reuses the ELEVENLABS_* env
// the landing-voice script established; injectable fetch for tests.

import { loggingEnabled } from "@/lib/messaging/zrm";

const API_BASE = "https://api.elevenlabs.io/v1";

// A per-practice voice arrives per call (voiceOverride), so only the API key
// is a hard requirement here; synthesizeUlawStream still throws when NEITHER
// voice source is present.
export function ttsConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY);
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
    `${API_BASE}/text-to-speech/${voiceId}/stream?output_format=ulaw_8000&optimize_streaming_latency=3`,
    {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        // Flash v2.5 (~75ms) rather than the multilingual model the other
        // paths use — this one is on the < 1.5 s/turn phone budget, and Flash
        // is also half the price per character. Flash skips number
        // normalization, which costs us nothing: speakableRo() has already
        // rewritten times and phone numbers as Romanian words upstream.
        model_id:
          process.env.ELEVENLABS_TTS_MODEL_REALTIME ?? "eleven_flash_v2_5",
        // Explicit — short Romanian utterances misdetect under autodetect,
        // and a mislabeled language mangles ă/â/î/ș/ț.
        language_code: "ro",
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
  opts: { voiceId?: string | null; modelId?: string } = {},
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
        model_id: opts.modelId ?? process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2",
        // Spoken assistant answers quote the clinical record — same zero
        // retention rule as every other path carrying patient text.
        enable_logging: loggingEnabled(),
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
