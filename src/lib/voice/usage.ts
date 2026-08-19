// Per-practice ElevenLabs accounting (tier1.voice_usage, migration 0074).
//
// Mirrors the discipline in @/lib/ai/client.ts: writes are BEST EFFORT. An
// accounting hiccup must never fail a consultation transcript or a spoken
// answer, so every failure is logged and swallowed.
//
// No PHI reaches this table — unit counts and a model label only, never the
// transcript or the synthesized text.

import { db1 } from "@/lib/db/tier1/client";
import { voiceUsage } from "@/lib/db/tier1/schema";

export type VoiceUsageKind = "stt_batch" | "stt_realtime" | "tts";

export async function recordVoiceUsage(entry: {
  practiceId: string;
  kind: VoiceUsageKind;
  model: string;
  /** Billable audio duration; STT is priced per hour. */
  audioSeconds?: number;
  /** Billable character count; TTS is priced per 1k characters. */
  characters?: number;
}): Promise<void> {
  try {
    await db1.insert(voiceUsage).values({
      practiceId: entry.practiceId,
      kind: entry.kind,
      model: entry.model,
      audioSeconds: Math.round(entry.audioSeconds ?? 0),
      characters: entry.characters ?? 0,
    });
  } catch (err) {
    console.error("voice_usage logging failed", err);
  }
}
