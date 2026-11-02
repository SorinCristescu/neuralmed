-- 0146: Telemedicina, the doctor's quick message (ticket #253, part 5.4b;
-- plan docs/plans/telemedicina.md, Q-C5).
--
-- tier1.teleconsult_sessions gains the last quick message the doctor sent to
-- the waiting patient: «Întârzii 5 minute», «Vă primesc imediat», «Vă rog să
-- reîncercați conexiunea». Stored as a key from a fixed list, never free
-- text, so the table stays free of clinical data. The patient's page reads it
-- with its heartbeat; it works before the doctor is in the room.
--
-- Additive and idempotent. Run as `postgres`, demo first, then production.

BEGIN;

ALTER TABLE tier1.teleconsult_sessions
  ADD COLUMN IF NOT EXISTS doctor_message    TEXT,
  ADD COLUMN IF NOT EXISTS doctor_message_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teleconsult_sessions_doctor_message') THEN
    ALTER TABLE tier1.teleconsult_sessions
      ADD CONSTRAINT teleconsult_sessions_doctor_message
      CHECK (doctor_message IS NULL OR doctor_message IN ('late5', 'soon', 'reconnect'));
  END IF;
END $$;

COMMIT;
