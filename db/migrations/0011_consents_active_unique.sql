-- 0011_consents_active_unique.sql
-- One ACTIVE consent per (patient, practice, kind) — grantConsent's
-- idempotency must hold under concurrency, and check-then-insert cannot
-- (TASK-032 review finding). Revoked rows stay unaffected: history keeps
-- every grant/revoke cycle. Run as `postgres`.

CREATE UNIQUE INDEX consents_active_kind_unique
  ON tier2.consents (patient_id, practice_id, kind)
  WHERE revoked_at IS NULL;
