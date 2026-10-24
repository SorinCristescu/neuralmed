-- 0115_appointment_action_key.sql
-- Cheile de acces ale Programării (ticket #71, spec #65): the e-mails about a
-- Programare link to a public page where the Pacient confirms or cancels it
-- (/programare/<key>). The key is the only credential, so it follows the form
-- access keys (0102): `<practiceId>.<secret>`, and only its SHA-256 is stored
-- here. A database leak must not hand over live links; the plaintext exists
-- only in the e-mail.
--
-- Several keys per Programare: every e-mail mints its own (the confirmation
-- now, the reminder and the move e-mail later), and a new one never kills the
-- links already sent. A key needs no expiry of its own: what it may do is
-- re-derived from the Programare on every use (its status, its start time,
-- the Cabinet's self-service window).
--
-- Tier1 like the appointment, with practice_id, so tier1.delete_practice
-- (0104) removes a deleted cabinet's keys with the rest. Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier1.appointment_action_key (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  appointment_id  UUID NOT NULL REFERENCES tier1.appointments(id) ON DELETE CASCADE,
  key_hash        CHAR(64) NOT NULL UNIQUE,   -- sha256 hex; the key itself is never stored
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS appointment_action_key_appointment_idx
  ON tier1.appointment_action_key (appointment_id);

-- Minted by the sender, read by the page. No UPDATE or DELETE: a key goes
-- with its Programare.
GRANT SELECT, INSERT ON tier1.appointment_action_key TO tier1_worker;
