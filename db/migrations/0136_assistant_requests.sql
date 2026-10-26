-- 0136: the doctor's assistant counts its questions (ticket #103, spec #67).
--
-- One row per question a Membru asks the assistant (one turn, whatever the
-- number of model calls in it — those stay in tier1.ai_usage). The assistant
-- refuses past a per-Membru limit in the last minute and the last 24 hours
-- (src/features/assistant/server/limits.ts), so a runaway client or a misuse
-- cannot run up the AI bill. No question text: who and when, nothing else.
--
-- Tier1, with practice_id and member_id: deleting a cabinet or a Membru
-- removes its rows. Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier1.assistant_request (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  member_id   UUID NOT NULL REFERENCES tier1.members(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS assistant_request_member_idx
  ON tier1.assistant_request (member_id, created_at DESC);

GRANT SELECT, INSERT ON tier1.assistant_request TO tier1_worker;
