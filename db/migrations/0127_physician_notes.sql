-- 0127: the Note de la medic (ticket #92, spec #66, plan Q30).
--
-- A text a Medic writes, or approves when the assistant proposes it, for the
-- Pacient. It shows in the Fișa of the patient portal and is announced by
-- e-mail and push. It may hold Date clinice: it is not a Mesaj (0125), and the
-- Recepție never reads it.
--
--   the cabinet   the Medic who wrote it, like Analize (0042): physician-own;
--   the portal    every account that sees the Pacient, from the cabinets that
--                 Pacient attends (portal_patient_at_practice, 0073).
--
-- A Notă is sent, not drafted: no UPDATE, no DELETE. The Pacient's record
-- going away takes its notes with it.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.physician_notes (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id  UUID        NOT NULL,
  patient_id   UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  physician_id UUID        NOT NULL,
  body         TEXT        NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  -- record: written in the Fișa; assistant: proposed by the assistant, approved by the Medic.
  source       TEXT        NOT NULL CHECK (source IN ('record', 'assistant')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS physician_notes_patient_idx
  ON tier2.physician_notes (patient_id, created_at DESC);

ALTER TABLE tier2.physician_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.physician_notes FORCE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.physician_notes FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.physician_notes TO tier2_worker;

DROP POLICY IF EXISTS physician_notes_select_own ON tier2.physician_notes;
CREATE POLICY physician_notes_select_own ON tier2.physician_notes
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

DROP POLICY IF EXISTS physician_notes_insert_own ON tier2.physician_notes;
CREATE POLICY physician_notes_insert_own ON tier2.physician_notes
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS physician_notes_select_portal ON tier2.physician_notes;
CREATE POLICY physician_notes_select_portal ON tier2.physician_notes
  FOR SELECT TO tier2_worker
  USING (tier2.portal_patient_at_practice(patient_id, practice_id));
