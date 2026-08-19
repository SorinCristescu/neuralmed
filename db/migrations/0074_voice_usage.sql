-- 0074_voice_usage.sql
-- Per-practice ElevenLabs accounting (docs/decisions/elevenlabs-model-and-plan.md).
-- tier1.ai_usage counts Claude tokens only, so before this table no STT minute
-- or TTS character was recorded anywhere and overage exposure was unbounded.
--
-- Deliberately NOT folded into ai_usage: that table's `task` CHECK enumerates
-- Claude tasks, and voice is billed on two different units (hours for STT,
-- characters for TTS) that would have to masquerade as token counts.
--
-- Tier1 — operational data, no PHI: unit counts and a model label only, never
-- the transcript or the synthesized text.
-- Run as `postgres` (0001 grants tier1_worker CRUD via default privileges).

CREATE TABLE tier1.voice_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  -- stt_realtime is reserved: the reception relay is a plain Node process with
  -- no DB access, so those seconds are not written yet (see the decision doc).
  kind VARCHAR(20) NOT NULL
    CHECK (kind IN ('stt_batch','stt_realtime','tts')),
  model VARCHAR(60) NOT NULL,
  -- Exactly one of these is meaningful per row: STT bills per hour, TTS per
  -- character. The unused one stays 0 rather than NULL so SUM() needs no COALESCE.
  audio_seconds INT NOT NULL DEFAULT 0,
  characters INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX voice_usage_practice_idx ON tier1.voice_usage (practice_id, created_at);
