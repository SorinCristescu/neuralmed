-- ---------------------------------------------------------------------------
-- 0014: visits.draft_ready_at (TASK-043)
--
-- The review queue is FIFO by how long a draft has waited. visits.updated_at
-- can't carry that: the set_updated_at trigger (0010) rewrites it to NOW() on
-- ANY row update, so a later status/flag write would reset a draft's apparent
-- age and reshuffle the queue. This column is stamped ONCE, when the pipeline
-- flips the visit to draft_ready, and never moves after — a stable ordering
-- and age key.
-- ---------------------------------------------------------------------------

ALTER TABLE tier2.visits ADD COLUMN draft_ready_at TIMESTAMPTZ;

CREATE INDEX visits_draft_ready_at_idx
  ON tier2.visits (practice_id, physician_id, draft_ready_at)
  WHERE status = 'draft_ready';
