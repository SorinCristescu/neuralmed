-- 0095_workflows_phase_b.sql
-- Automatizări, Phase B (docs/plans/automatizari.md, steps 13–17):
--   workflow_credentials  encrypted secrets the HTTP and Slack nodes use
--                         (AES-256-GCM, src/lib/crypto/secretbox.ts); the
--                         plaintext never reaches the database or a run
--   workflow_approvals    a run paused on an "Aprobare" node, decided in
--                         Automatizări → Aprobări
--   workflow_send_log     one row per outreach message sent, for the
--                         per-recipient and daily caps (recipient hashed)
--   workflow_runs         parent_run_id + trigger_kind 'workflow' for the
--                         child runs that "Lot" and "Sub-workflow" start
-- Tier1: platform data only. Run as `postgres`.

CREATE TABLE tier1.workflow_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type VARCHAR(20) NOT NULL CHECK (type IN ('http_header','slack_webhook')),
  name VARCHAR(80) NOT NULL UNIQUE,
  -- base64: AES-256-GCM ciphertext with the auth tag appended, and its IV.
  ciphertext TEXT NOT NULL,
  iv VARCHAR(32) NOT NULL,
  key_id VARCHAR(16) NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER workflow_credentials_set_updated_at
  BEFORE UPDATE ON tier1.workflow_credentials
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

CREATE TABLE tier1.workflow_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES tier1.workflows(id) ON DELETE CASCADE,
  run_id UUID NOT NULL REFERENCES tier1.workflow_runs(id) ON DELETE CASCADE,
  node_id VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  -- The text the approver may edit before approving (e.g. an e-mail body).
  message TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  item_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(10) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','expired')),
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (run_id, node_id)
);

CREATE INDEX workflow_approvals_pending_idx
  ON tier1.workflow_approvals (created_at DESC) WHERE status = 'pending';

CREATE TABLE tier1.workflow_send_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel VARCHAR(10) NOT NULL CHECK (channel IN ('email')),
  recipient_hash CHAR(64) NOT NULL,
  workflow_id UUID NOT NULL REFERENCES tier1.workflows(id) ON DELETE CASCADE,
  run_id UUID REFERENCES tier1.workflow_runs(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX workflow_send_log_recipient_idx
  ON tier1.workflow_send_log (workflow_id, recipient_hash, created_at DESC);
CREATE INDEX workflow_send_log_day_idx
  ON tier1.workflow_send_log (created_at DESC);

ALTER TABLE tier1.workflow_runs
  ADD COLUMN parent_run_id UUID REFERENCES tier1.workflow_runs(id) ON DELETE SET NULL;

ALTER TABLE tier1.workflow_runs DROP CONSTRAINT IF EXISTS workflow_runs_trigger_kind_check;
ALTER TABLE tier1.workflow_runs ADD CONSTRAINT workflow_runs_trigger_kind_check
  CHECK (trigger_kind IN ('manual','schedule','event','webhook','workflow'));
