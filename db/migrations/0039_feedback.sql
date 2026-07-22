-- TASK-097: structured 30/90-day pilot feedback (vision § User Journey —
-- "advocacy is harvested, not awaited"). Business data, zero PHI → tier1.
-- One response per member per milestone; the day-30/day-90 prompts render
-- from practice age, so no scheduling table is needed.

CREATE TABLE tier1.feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES tier1.members(id) ON DELETE CASCADE,
  milestone VARCHAR(10) NOT NULL CHECK (milestone IN ('day30', 'day90')),
  -- 1–5: "Cât de probabil e să ne recomandați unui coleg?"
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  -- Structured answers only: { keeps: text, missing: text, referral: bool }
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (practice_id, member_id, milestone)
);

CREATE INDEX feedback_practice_idx ON tier1.feedback (practice_id, milestone);
