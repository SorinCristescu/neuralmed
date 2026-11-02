-- 0148: Telemedicina, «Nu s-a ținut» (ticket #256, part 5.7b; plan T7, Q-B9, Q-E2).
--
-- tier1.teleconsult_reports: a patient says a Teleconsultație marked held
-- did not really happen, within 24 h of its close. The cabinet (its Admin or
-- the appointment's doctor) gives its version, then the Platform decides:
-- held, or not held (in Faza B, not held means the money goes back).
-- One report per appointment. The reason is a key from a fixed list; the
-- notes are short and the screens ask for no medical details: this table
-- holds no clinical data.
--
-- Additive and idempotent. Run as `postgres`, demo first, then production.

BEGIN;

CREATE TABLE IF NOT EXISTS tier1.teleconsult_reports (
  appointment_id      UUID        PRIMARY KEY REFERENCES tier1.appointments(id) ON DELETE CASCADE,
  practice_id         UUID        NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  reason              TEXT        NOT NULL CHECK (reason IN ('not_held', 'cut_short', 'no_doctor', 'other')),
  patient_note        TEXT        CHECK (patient_note IS NULL OR char_length(patient_note) <= 500),
  reported_by         TEXT        NOT NULL, -- the portal account's Clerk user id
  reported_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cabinet_version     TEXT        CHECK (cabinet_version IS NULL OR char_length(cabinet_version) <= 1000),
  cabinet_answered_by UUID,
  cabinet_answered_at TIMESTAMPTZ,
  decision            TEXT        CHECK (decision IS NULL OR decision IN ('held', 'not_held')),
  decision_note       TEXT        CHECK (decision_note IS NULL OR char_length(decision_note) <= 500),
  decided_by          TEXT,       -- the Platform member's Clerk user id
  decided_at          TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS teleconsult_reports_open_idx
  ON tier1.teleconsult_reports (practice_id, cabinet_answered_at, decided_at);

COMMIT;
