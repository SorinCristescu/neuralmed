-- ---------------------------------------------------------------------------
-- 0017: tier2.tasks (TASK-053) — staff work items, per PRD § Data Model.
-- Sources today: reception handoffs and urgency-triage alerts (webhook/agent
-- paths, member-less system context); Phase 4 adds follow-up escalations.
--
-- Visibility is ROLE-shaped (reports-and-notifications §3):
--   assistant tasks → assistants and admins (reception is operational work);
--   physician tasks → physicians only, and when physician_id is set, ONLY
--   that physician (clinically scoped — a colleague never sees it).
-- INSERT is practice-scoped only, so the system context can create tasks.
-- No DELETE — resolution is a status change (done/dismissed), audit-shaped.
-- ---------------------------------------------------------------------------

CREATE TABLE tier2.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  assignee_role VARCHAR(20) NOT NULL
    CHECK (assignee_role IN ('physician','assistant')),
  physician_id UUID,                          -- set when clinically scoped
  patient_id UUID REFERENCES tier2.patients(id),
  source VARCHAR(30) NOT NULL,                -- 'reception_handoff','urgency_triage','followup_urgent','followup_attention'
  detail JSONB NOT NULL,                      -- context (conversation id, reason, phone) — tier2, never leaves
  status VARCHAR(15) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','done','dismissed')),
  resolved_by UUID,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Dashboards list open tasks newest-first per practice.
CREATE INDEX tasks_practice_status_created_idx
  ON tier2.tasks (practice_id, status, created_at DESC);

CREATE TRIGGER tasks_set_updated_at
  BEFORE UPDATE ON tier2.tasks
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.tasks FORCE  ROW LEVEL SECURITY;

-- Shared role-shaped visibility clause (SELECT and UPDATE alike).
-- Inlined twice — policies cannot share expressions.
CREATE POLICY tasks_select_role ON tier2.tasks
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (assignee_role = 'assistant'
        AND NULLIF(current_setting('app.member_role', true), '') IN ('assistant','admin'))
      OR (assignee_role = 'physician'
        AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND (physician_id IS NULL
             OR physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid))
    )
  );

-- System context (webhook/agent) creates tasks: practice check only, plus
-- the anti-claim guard when a patient is linked.
CREATE POLICY tasks_insert_practice ON tier2.tasks
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (patient_id IS NULL OR tier2.patient_visible(patient_id))
  );

CREATE POLICY tasks_update_role ON tier2.tasks
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (assignee_role = 'assistant'
        AND NULLIF(current_setting('app.member_role', true), '') IN ('assistant','admin'))
      OR (assignee_role = 'physician'
        AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND (physician_id IS NULL
             OR physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid))
    )
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );
