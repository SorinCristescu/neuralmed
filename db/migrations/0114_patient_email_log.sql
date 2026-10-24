-- 0114_patient_email_log.sql
-- Jurnalul emailurilor (ticket #68, spec #65): every e-mail to a Pacient goes
-- through one sender (src/features/notifications/server/patient-email.ts),
-- and every attempt leaves one row here, so Platformă can answer
-- "n-am primit nimic". A missing Resend key or an HTTP error is a 'failed'
-- row, never silence; 'skipped' is the demo refusing a seed address.
--
-- No message content and no address in clear: the recipient is masked
-- (io***@g***.com) before it is written. kind has no CHECK on purpose: each
-- new patient e-mail (confirmation, mutare, anulare…) adds a kind in code.
--
-- Tier1, with practice_id, so tier1.delete_practice (0104) removes a deleted
-- cabinet's rows with the rest. Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier1.patient_email_log (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind             VARCHAR(40) NOT NULL,
  practice_id      UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  recipient_masked VARCHAR(320) NOT NULL,
  outcome          VARCHAR(10) NOT NULL CHECK (outcome IN ('sent', 'failed', 'skipped')),
  -- Why it did not go: no_key, http_<status>, network, demo_address.
  error            VARCHAR(40),
  resend_id        VARCHAR(100),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((outcome = 'sent') = (error IS NULL))
);

CREATE INDEX IF NOT EXISTS patient_email_log_created_idx
  ON tier1.patient_email_log (created_at DESC);
CREATE INDEX IF NOT EXISTS patient_email_log_practice_idx
  ON tier1.patient_email_log (practice_id, created_at DESC);

GRANT SELECT, INSERT ON tier1.patient_email_log TO tier1_worker;
