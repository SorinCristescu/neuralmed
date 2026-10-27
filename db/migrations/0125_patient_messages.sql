-- 0125: the Mesaje between a Pacient and the Recepție (ticket #90, spec #66).
--
-- One thread per Pacient and Cabinet, for administrative matters only: a
-- Mesaj is not clinical data. Who sees it:
--
--   the cabinet   its Recepție and its Admini (app.member_role = receptionist
--                 or app.is_admin), for a Pacient the cabinet sees
--                 (tier2.patient_visible). The clinical staff (a physician or
--                 an assistant who is not an admin) reads nothing;
--   the portal    every account that sees the Pacient (portal_patient_ids,
--                 0120), and only with the cabinets that Pacient attends
--                 (tier2.portal_patient_at_practice, 0073).
--
-- Each side writes only its own Mesaje, signed with its own identity, and may
-- mark only the other side's Mesaje as read: UPDATE is granted on read_at
-- alone, so no one edits a text after it is sent. Nothing is deleted; the
-- Pacient's record going away takes its Mesaje with it.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.patient_messages (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id          UUID        NOT NULL,
  patient_id           UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  -- patient: written in the portal, by an account that sees the Pacient;
  -- practice: written by a member of the Recepție or an Admin.
  author               TEXT        NOT NULL CHECK (author IN ('patient', 'practice')),
  author_clerk_user_id TEXT,
  author_member_id     UUID,
  body                 TEXT        NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- When the other side read it.
  read_at              TIMESTAMPTZ,
  CONSTRAINT patient_messages_signed CHECK (
    (author = 'patient' AND author_clerk_user_id IS NOT NULL AND author_member_id IS NULL)
    OR (author = 'practice' AND author_member_id IS NOT NULL AND author_clerk_user_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS patient_messages_thread_idx
  ON tier2.patient_messages (practice_id, patient_id, created_at);
-- The Recepție's unread count: the cabinet's Mesaje from patients not yet read.
CREATE INDEX IF NOT EXISTS patient_messages_unread_idx
  ON tier2.patient_messages (practice_id)
  WHERE author = 'patient' AND read_at IS NULL;

ALTER TABLE tier2.patient_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.patient_messages FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.patient_messages TO tier2_worker;
GRANT UPDATE (read_at) ON tier2.patient_messages TO tier2_worker;

-- ---------------------------------------------------------------------------
-- The cabinet: its Recepție and its Admini
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS patient_messages_select_reception ON tier2.patient_messages;
CREATE POLICY patient_messages_select_reception ON tier2.patient_messages
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (NULLIF(current_setting('app.member_role', true), '') = 'receptionist'
         OR current_setting('app.is_admin', true) = 'true')
  );

DROP POLICY IF EXISTS patient_messages_insert_reception ON tier2.patient_messages;
CREATE POLICY patient_messages_insert_reception ON tier2.patient_messages
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (NULLIF(current_setting('app.member_role', true), '') = 'receptionist'
         OR current_setting('app.is_admin', true) = 'true')
    AND author = 'practice'
    AND author_member_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND read_at IS NULL
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS patient_messages_read_reception ON tier2.patient_messages;
CREATE POLICY patient_messages_read_reception ON tier2.patient_messages
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (NULLIF(current_setting('app.member_role', true), '') = 'receptionist'
         OR current_setting('app.is_admin', true) = 'true')
    AND author = 'patient'
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND author = 'patient'
  );

-- ---------------------------------------------------------------------------
-- The portal: every account that sees the Pacient
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS patient_messages_select_portal ON tier2.patient_messages;
CREATE POLICY patient_messages_select_portal ON tier2.patient_messages
  FOR SELECT TO tier2_worker
  USING (tier2.portal_patient_at_practice(patient_id, practice_id));

DROP POLICY IF EXISTS patient_messages_insert_portal ON tier2.patient_messages;
CREATE POLICY patient_messages_insert_portal ON tier2.patient_messages
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND author = 'patient'
    AND author_clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
    AND read_at IS NULL
  );

DROP POLICY IF EXISTS patient_messages_read_portal ON tier2.patient_messages;
CREATE POLICY patient_messages_read_portal ON tier2.patient_messages
  FOR UPDATE TO tier2_worker
  USING (tier2.portal_patient_at_practice(patient_id, practice_id) AND author = 'practice')
  WITH CHECK (tier2.portal_patient_at_practice(patient_id, practice_id) AND author = 'practice');
