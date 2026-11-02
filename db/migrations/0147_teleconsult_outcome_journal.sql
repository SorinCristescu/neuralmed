-- 0147: Telemedicina, after the call (ticket #256, plan docs/plans/telemedicina.md T7).
--
-- tier1.teleconsult_outcomes: how a Teleconsultație ended, once (PK on the
-- appointment). No clinical data, like teleconsult_sessions (0145):
--   completed       «Încheiată normal»
--   converted       «Transformă în consultație la cabinet»
--   technical       «Neefectuată (motive tehnice)»
--   patient_absent  «Pacientul nu a venit» (the doctor, 10 min after the start, Q-B10)
--   doctor_absent   the doctor did not enter within 15 min (automatic)
--   decided_by is the doctor; null for the automatic one. «Mută» is not an
--   outcome: the Teleconsultație goes on at the new hour.
--
-- tier2.teleconsult_journals: the journal HG 1133/2022 art. 10 asks for in
-- the Fișa (channel, interval, participants, documents, incidents), frozen
-- when the doctor closes or moves the call. Several per appointment (moved,
-- then completed). Linked to the visit the doctor started in the call, if
-- any. Read by the cabinet's clinical staff; written by the appointment's
-- doctor. No UPDATE, no DELETE: a journal is a record.
--
-- Additive and idempotent. Run as `postgres`, demo first, then production.

BEGIN;

CREATE TABLE IF NOT EXISTS tier1.teleconsult_outcomes (
  appointment_id UUID        PRIMARY KEY REFERENCES tier1.appointments(id) ON DELETE CASCADE,
  practice_id    UUID        NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  outcome        TEXT        NOT NULL CHECK (outcome IN ('completed', 'converted', 'technical', 'patient_absent', 'doctor_absent')),
  decided_by     UUID,
  decided_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS teleconsult_outcomes_practice_idx
  ON tier1.teleconsult_outcomes (practice_id, decided_at DESC);

CREATE TABLE IF NOT EXISTS tier2.teleconsult_journals (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id    UUID        NOT NULL,
  patient_id     UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  physician_id   UUID        NOT NULL,
  appointment_id UUID        NOT NULL,
  visit_id       UUID        REFERENCES tier2.visits(id),
  outcome        TEXT        NOT NULL CHECK (outcome IN ('completed', 'converted', 'moved', 'technical', 'patient_absent')),
  journal        JSONB       NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS teleconsult_journals_patient_idx
  ON tier2.teleconsult_journals (patient_id, created_at DESC);

ALTER TABLE tier2.teleconsult_journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.teleconsult_journals FORCE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.teleconsult_journals FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.teleconsult_journals TO tier2_worker;

DROP POLICY IF EXISTS teleconsult_journals_select_clinical ON tier2.teleconsult_journals;
CREATE POLICY teleconsult_journals_select_clinical ON tier2.teleconsult_journals
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') IN ('physician', 'assistant')
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS teleconsult_journals_insert_own ON tier2.teleconsult_journals;
CREATE POLICY teleconsult_journals_insert_own ON tier2.teleconsult_journals
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

COMMIT;
