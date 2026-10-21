-- 0087_workflows.sql
-- Automatizări (docs/plans/automatizari.md, step 2): staff-built workflows
-- over PLATFORM data, executed by Inngest. Tier1 by design: a workflow graph
-- holds node settings, never patient data, and the runner reads through
-- tier1_worker, which has no grant on tier2. Guarded in code by the
-- `workflows` platform capability (superAdmin-only), like every platform
-- table — no RLS on tier1.

-- A workflow and its editable draft. The graph that RUNS is always a
-- published, immutable version (workflow_versions).
CREATE TABLE tier1.workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500),
  status VARCHAR(10) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','active','paused')),
  draft_graph JSONB NOT NULL DEFAULT '{"nodes":[],"edges":[]}'::jsonb,
  active_version_id UUID,
  created_by TEXT NOT NULL,              -- staff clerk user id
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER workflows_set_updated_at
  BEFORE UPDATE ON tier1.workflows
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- Published versions: APPEND-ONLY, structurally. A run points at the exact
-- version it executed, so history can never be rewritten under it.
CREATE TABLE tier1.workflow_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES tier1.workflows(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  graph JSONB NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workflow_id, version)
);

REVOKE UPDATE, DELETE ON tier1.workflow_versions FROM tier1_worker;

ALTER TABLE tier1.workflows
  ADD CONSTRAINT workflows_active_version_fk
  FOREIGN KEY (active_version_id) REFERENCES tier1.workflow_versions(id);

-- What starts a published version. Rebuilt from the graph on publish.
CREATE TABLE tier1.workflow_triggers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES tier1.workflows(id) ON DELETE CASCADE,
  version_id UUID NOT NULL REFERENCES tier1.workflow_versions(id),
  kind VARCHAR(10) NOT NULL
    CHECK (kind IN ('manual','schedule','event','webhook')),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  next_run_at TIMESTAMPTZ,               -- schedule triggers only
  webhook_token_hash CHAR(64) UNIQUE,    -- sha256; the token itself is never stored
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX workflow_triggers_due_idx
  ON tier1.workflow_triggers (next_run_at)
  WHERE kind = 'schedule' AND enabled;
CREATE INDEX workflow_triggers_kind_idx
  ON tier1.workflow_triggers (kind) WHERE enabled;

CREATE TABLE tier1.workflow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES tier1.workflows(id) ON DELETE CASCADE,
  -- NULL for a test run of the unpublished draft (its graph is snapshotted
  -- in draft_graph below so the run stays reproducible).
  version_id UUID REFERENCES tier1.workflow_versions(id),
  draft_graph JSONB,
  mode VARCHAR(4) NOT NULL CHECK (mode IN ('live','test')),
  trigger_kind VARCHAR(10) NOT NULL
    CHECK (trigger_kind IN ('manual','schedule','event','webhook')),
  trigger_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(10) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','running','waiting','succeeded','failed','cancelled')),
  error TEXT,
  started_by TEXT,                       -- staff clerk id for manual runs
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  CHECK (version_id IS NOT NULL OR draft_graph IS NOT NULL)
);

CREATE INDEX workflow_runs_workflow_idx
  ON tier1.workflow_runs (workflow_id, created_at DESC);
CREATE INDEX workflow_runs_status_idx
  ON tier1.workflow_runs (status, created_at DESC);

-- One row per node execution. Outputs live HERE, not in Inngest step state,
-- so large item lists never hit the step payload limit. Purged after 30
-- days (plan step 25).
CREATE TABLE tier1.workflow_run_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES tier1.workflow_runs(id) ON DELETE CASCADE,
  node_id VARCHAR(64) NOT NULL,
  status VARCHAR(10) NOT NULL
    CHECK (status IN ('running','succeeded','failed','skipped','waiting')),
  attempt SMALLINT NOT NULL DEFAULT 1,
  input JSONB,
  output JSONB,                          -- { port: Item[] }, capped
  item_count INTEGER NOT NULL DEFAULT 0, -- true count, even when output is capped
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  UNIQUE (run_id, node_id)
);

-- Platform audit trail: who edited, published, ran or approved what.
-- audit.access_log cannot hold these (practice_id is NOT NULL there).
-- INSERT-only for audit_writer, like the access log; tier1_worker may read
-- it for the history views.
CREATE TABLE audit.platform_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_clerk_id TEXT NOT NULL,
  action VARCHAR(40) NOT NULL,           -- 'workflow.write', 'workflow.publish', ...
  resource_type VARCHAR(40) NOT NULL,
  resource_id UUID,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX platform_log_resource_idx
  ON audit.platform_log (resource_type, resource_id, at DESC);

GRANT INSERT ON audit.platform_log TO audit_writer;
GRANT USAGE ON SEQUENCE audit.platform_log_id_seq TO audit_writer;
GRANT SELECT ON audit.platform_log TO tier1_worker;
