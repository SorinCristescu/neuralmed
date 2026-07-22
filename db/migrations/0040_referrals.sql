-- TASK-088: referral letters (scrisori de trimitere) + ai_usage task fix.
--
-- 1. Widen the ai_usage task CHECK: adds 'referral' (this feature) and
--    'summary' (in use since Phase 4 / 0031 but never added here — usage
--    recording is best-effort in ai/client.ts, so summary token counts were
--    silently dropped; this makes them land).
ALTER TABLE tier1.ai_usage DROP CONSTRAINT ai_usage_task_check;
ALTER TABLE tier1.ai_usage ADD CONSTRAINT ai_usage_task_check
  CHECK (task IN ('classify','chat','chat_escalated','redact_pass','extract',
                  'form_draft','summary','referral'));

-- 2. Referral letters: model-drafted PROSE over the confirmed note's
--    content, physician-edited and explicitly confirmed (🔴 — the same
--    human-in-the-loop shape as notes). A visit may carry several letters
--    (different recipients). RLS: treating-physician-scoped, like notes.
CREATE TABLE tier2.referral_letters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id UUID NOT NULL,
  note_id UUID NOT NULL,
  practice_id UUID NOT NULL,
  physician_id UUID NOT NULL,
  patient_id UUID NOT NULL REFERENCES tier2.patients(id),
  recipient VARCHAR(160) NOT NULL,          -- „Către: Cardiologie / Dr. ..."
  body TEXT NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'confirmed')),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (note_id, practice_id, physician_id)
    REFERENCES tier2.notes (id, practice_id, physician_id)
);

CREATE INDEX referral_letters_visit_idx ON tier2.referral_letters (visit_id);
CREATE INDEX referral_letters_practice_idx
  ON tier2.referral_letters (practice_id, physician_id);

CREATE TRIGGER referral_letters_set_updated_at
  BEFORE UPDATE ON tier2.referral_letters
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.referral_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.referral_letters FORCE ROW LEVEL SECURITY;

CREATE POLICY referral_letters_select_own ON tier2.referral_letters
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

CREATE POLICY referral_letters_insert_own ON tier2.referral_letters
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

CREATE POLICY referral_letters_update_own ON tier2.referral_letters
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

GRANT SELECT, INSERT, UPDATE ON tier2.referral_letters TO tier2_worker;
