-- 0004_rls_canary.sql
-- RLS canary (TASK-013 / FR-032). No tier2 product tables exist until
-- Phase 2, but the tenant-isolation mechanism must be under CI from day
-- one. This table is BOTH the permanent CI tripwire and the reference
-- pattern every real tier2 table copies:
--   * RLS enabled AND FORCED
--   * policy keyed on current_setting('app.practice_id') — set per
--     transaction by the session context helper (TASK-009)
--   * physician-scoped rows additionally key on app.member_id
CREATE TABLE tier2.rls_canary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  physician_id UUID,                          -- NULL = practice-wide row
  label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE tier2.rls_canary ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.rls_canary FORCE ROW LEVEL SECURITY;

-- Practice scoping: a session only sees its own practice's rows. NULLIF
-- guards the empty-string case (current_setting with missing=true returns
-- '' inside some paths) — no context means no rows, never an error.
CREATE POLICY rls_canary_practice_isolation ON tier2.rls_canary
  FOR ALL TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

-- Physician scoping on clinical rows: physicians see only their own
-- clinical content; practice-wide rows (physician_id IS NULL) are visible
-- to the whole practice. Assistants/admins never see physician-scoped rows.
CREATE POLICY rls_canary_physician_scope ON tier2.rls_canary
  AS RESTRICTIVE
  FOR SELECT TO tier2_worker
  USING (
    physician_id IS NULL
    OR (
      NULLIF(current_setting('app.member_role', true), '') = 'physician'
      AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    )
  );
