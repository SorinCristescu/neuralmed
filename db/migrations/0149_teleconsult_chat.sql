-- 0149: Telemedicina, the chat and files of a Teleconsultație (ticket #254,
-- plan docs/plans/telemedicina.md T5, Q-B6, Q-B11).
--
-- tier2.teleconsult_messages: the patient and the appointment's doctor write
-- to each other, from the booking until the call ends (the server keeps the
-- window). Clinical data: they stay in our database, under RLS.
--   select  the cabinet's clinical staff; the patient's own portal account
--   insert  the appointment's doctor as «doctor»; the portal account as «patient»
--   no UPDATE, no DELETE: a message is part of the record.
-- tier2.teleconsult_attachments: images (PNG, JPEG) and PDFs, at most 3 per
-- message, 10 MB each; the files live in the private bucket
-- «teleconsult-files» under <practice>/<appointment>/; read through short
-- signed URLs after the RLS read.
-- tier1.teleconsult_chat_heads: how many messages a Teleconsultație has and
-- when the last came, nothing else: both sides poll this (unaudited) and read
-- the messages (audited, tier2) only when it moves.
--
-- Additive and idempotent. Run as `postgres`, demo first, then production.

BEGIN;

CREATE TABLE IF NOT EXISTS tier1.teleconsult_chat_heads (
  appointment_id  UUID        PRIMARY KEY REFERENCES tier1.appointments(id) ON DELETE CASCADE,
  practice_id     UUID        NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  message_count   INTEGER     NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS tier2.teleconsult_messages (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id          UUID        NOT NULL,
  patient_id           UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  appointment_id       UUID        NOT NULL,
  author               TEXT        NOT NULL CHECK (author IN ('patient', 'doctor')),
  author_member_id     UUID,
  author_clerk_user_id TEXT,
  body                 TEXT        NOT NULL DEFAULT '' CHECK (char_length(body) <= 2000),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT teleconsult_messages_author_shape CHECK (
    (author = 'doctor' AND author_member_id IS NOT NULL)
    OR (author = 'patient' AND author_clerk_user_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS teleconsult_messages_appointment_idx
  ON tier2.teleconsult_messages (appointment_id, created_at);

CREATE TABLE IF NOT EXISTS tier2.teleconsult_attachments (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id   UUID        NOT NULL REFERENCES tier2.teleconsult_messages(id) ON DELETE CASCADE,
  practice_id  UUID        NOT NULL,
  patient_id   UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  storage_path TEXT        NOT NULL,
  mime         TEXT        NOT NULL CHECK (mime IN ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes   INTEGER     NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  file_name    TEXT        NOT NULL CHECK (char_length(file_name) <= 200),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS teleconsult_attachments_message_idx
  ON tier2.teleconsult_attachments (message_id);

ALTER TABLE tier2.teleconsult_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.teleconsult_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE tier2.teleconsult_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.teleconsult_attachments FORCE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.teleconsult_messages FROM tier2_worker;
REVOKE ALL ON tier2.teleconsult_attachments FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.teleconsult_messages TO tier2_worker;
GRANT SELECT, INSERT ON tier2.teleconsult_attachments TO tier2_worker;

-- Messages ------------------------------------------------------------------
DROP POLICY IF EXISTS teleconsult_messages_select_clinical ON tier2.teleconsult_messages;
CREATE POLICY teleconsult_messages_select_clinical ON tier2.teleconsult_messages
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') IN ('physician', 'assistant')
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS teleconsult_messages_select_portal ON tier2.teleconsult_messages;
CREATE POLICY teleconsult_messages_select_portal ON tier2.teleconsult_messages
  FOR SELECT TO tier2_worker
  USING (tier2.portal_patient_at_practice(patient_id, practice_id));

DROP POLICY IF EXISTS teleconsult_messages_insert_doctor ON tier2.teleconsult_messages;
CREATE POLICY teleconsult_messages_insert_doctor ON tier2.teleconsult_messages
  FOR INSERT TO tier2_worker
  WITH CHECK (
    author = 'doctor'
    AND practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND author_member_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS teleconsult_messages_insert_portal ON tier2.teleconsult_messages;
CREATE POLICY teleconsult_messages_insert_portal ON tier2.teleconsult_messages
  FOR INSERT TO tier2_worker
  WITH CHECK (
    author = 'patient'
    AND tier2.portal_patient_at_practice(patient_id, practice_id)
    AND author_clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
  );

-- Attachments: whoever may read or write the message, may read or attach to it.
DROP POLICY IF EXISTS teleconsult_attachments_select_clinical ON tier2.teleconsult_attachments;
CREATE POLICY teleconsult_attachments_select_clinical ON tier2.teleconsult_attachments
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') IN ('physician', 'assistant')
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS teleconsult_attachments_select_portal ON tier2.teleconsult_attachments;
CREATE POLICY teleconsult_attachments_select_portal ON tier2.teleconsult_attachments
  FOR SELECT TO tier2_worker
  USING (tier2.portal_patient_at_practice(patient_id, practice_id));

DROP POLICY IF EXISTS teleconsult_attachments_insert ON tier2.teleconsult_attachments;
CREATE POLICY teleconsult_attachments_insert ON tier2.teleconsult_attachments
  FOR INSERT TO tier2_worker
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM tier2.teleconsult_messages m
       WHERE m.id = message_id
         AND m.patient_id = teleconsult_attachments.patient_id
         AND m.practice_id = teleconsult_attachments.practice_id
         AND (
           (m.author = 'doctor' AND m.author_member_id = NULLIF(current_setting('app.member_id', true), '')::uuid)
           OR (m.author = 'patient' AND m.author_clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), ''))
         )
    )
  );

COMMIT;
