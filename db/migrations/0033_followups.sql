-- 0033: tier2.followups (TASK-060, PRD § Data Model) — physician-triggered,
-- automated-execution follow-ups (🔵 human trigger). Created at note-confirm
-- time; sent by the send-followups cron (0061); responses classified into
-- stable / needs_attention / urgent (0062).
--
-- Access shape:
--   INSERT  — the treating physician, at confirm time (own physician_id).
--   SELECT  — the physician for their own rows (RETURNING + any dashboard),
--             OR the member-less SYSTEM context (cron/webhook/classification),
--             practice-scoped.
--   UPDATE  — the SYSTEM context only (sent_at, status, response,
--             classification). Physicians never edit a scheduled follow-up.
--   No DELETE — a cancelled follow-up is a status change, audit-shaped.

CREATE TABLE tier2.followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id UUID NOT NULL REFERENCES tier2.visits(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES tier2.patients(id),
  physician_id UUID NOT NULL,
  practice_id UUID NOT NULL,
  template_version_id UUID NOT NULL,           -- followup-kind form template version
  scheduled_at TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ,
  response JSONB,                              -- {structured:{...}} or {freeText:"..."}
  classification VARCHAR(20)
    CHECK (classification IN ('stable','needs_attention','urgent')),
  status VARCHAR(20) NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','sent','responded','closed','escalated')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The send cron claims due rows: status='scheduled' AND scheduled_at <= now.
CREATE INDEX followups_status_scheduled_idx
  ON tier2.followups (status, scheduled_at);
-- Inbound reply routing (0061) resolves a followup-bound conversation.
CREATE INDEX followups_patient_status_idx
  ON tier2.followups (patient_id, status);

CREATE TRIGGER followups_set_updated_at
  BEFORE UPDATE ON tier2.followups
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.followups FORCE  ROW LEVEL SECURITY;

-- Member-less system context: app.member_id is empty (systemPracticeContext).
CREATE POLICY followups_insert_physician ON tier2.followups
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

-- Physician reads own; system context (cron/webhook/classification) reads
-- practice-wide. RETURNING on the physician INSERT needs the own-row arm.
CREATE POLICY followups_select_own_or_system ON tier2.followups
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid)
      OR NULLIF(current_setting('app.member_id', true), '') IS NULL
    )
  );

-- Only the member-less system context updates (send stamp, response,
-- classification, status). Never a member session.
CREATE POLICY followups_update_system ON tier2.followups
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_id', true), '') IS NULL
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

GRANT SELECT, INSERT, UPDATE ON tier2.followups TO tier2_worker;
