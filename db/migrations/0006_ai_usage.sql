-- 0006_ai_usage.sql
-- Per-practice AI token accounting (TASK-022, PRD § Stack Integration):
-- every Claude call through src/lib/ai/client.ts writes one row. Tier1 —
-- business/operational data, no PHI (task label + token counts only).
-- Run as `postgres` (0001 grants tier1_worker CRUD via default privileges).

CREATE TABLE tier1.ai_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  task VARCHAR(30) NOT NULL
    CHECK (task IN ('classify','chat','redact_pass','extract','form_draft')),
  model VARCHAR(60) NOT NULL,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ai_usage_practice_idx ON tier1.ai_usage (practice_id, created_at);
