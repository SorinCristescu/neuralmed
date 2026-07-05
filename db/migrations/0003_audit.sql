-- 0003_audit.sql
-- Immutable access log (TASK-010), per PRD § Data Model — audit.
-- audit_writer already holds INSERT-only default privileges from 0001;
-- BIGINT identity means inserts need sequence USAGE (also granted in 0001).
-- No UPDATE/DELETE grants to anyone but the break-glass postgres admin.

CREATE TABLE audit.access_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_clerk_id TEXT NOT NULL,
  actor_member_id UUID,
  practice_id UUID NOT NULL,
  action VARCHAR(40) NOT NULL,                -- 'note.read','patient.read','draft.confirm',...
  patient_id UUID,
  resource_table VARCHAR(60),
  resource_id UUID,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX access_log_practice_at_idx ON audit.access_log (practice_id, at);
CREATE INDEX access_log_patient_idx ON audit.access_log (patient_id) WHERE patient_id IS NOT NULL;
