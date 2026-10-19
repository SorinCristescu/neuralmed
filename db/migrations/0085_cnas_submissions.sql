-- 0085_cnas_submissions.sql
--
-- One row per call to CNAS (docs/cnas-agent-protocol.md §10,
-- docs/cnas-pias-integration.md). P2 covers the insured-status check
-- (getInsured) and the lookup of an incoming referral (getClinicReferral /
-- getLabReferral). P3 will add prescriptions.
--
-- tier2: the request carries the patient's CNP, and the response carries their
-- insurance status. The tier1 agent_job that triggers the call holds only
-- this row's id; the agent fetches the envelope from the App and posts the
-- response back, so patient data never passes through the hub or a tier1 table.
--
-- Visibility follows the physician-owned clinical artefacts (0067): the
-- physician who asked sees their own calls. The request is frozen once
-- created; the response is written once.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.cnas_submission (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id       UUID NOT NULL,
  patient_id        UUID NOT NULL REFERENCES tier2.patients(id),
  physician_id      UUID NOT NULL,
  -- tier1 ids, not foreign keys: tier2 never references tier1 (0001).
  credential_id     UUID NOT NULL,
  device_id         UUID NOT NULL,
  agent_job_id      UUID,
  operation         VARCHAR(30) NOT NULL CHECK (operation IN (
    'getInsured','getClinicReferral','getLabReferral'
  )),
  environment       VARCHAR(4) NOT NULL CHECK (environment IN ('test','prod')),
  service_url       TEXT NOT NULL,
  ocsp_url          TEXT NOT NULL,
  cnas_username     VARCHAR(40) NOT NULL,
  request_envelope  TEXT NOT NULL,
  -- The non-envelope inputs worth keeping for interpretation (e.g. the
  -- referral identifiers typed in), never the CAS licence key.
  request_meta      JSONB NOT NULL DEFAULT '{}'::jsonb,
  status            VARCHAR(10) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','fetched','answered','failed','expired')),
  http_status       INTEGER,
  response_body     TEXT,
  transport_error   JSONB,
  -- Parsed outcome for the UI (InsuredResult / ReferralResult).
  result            JSONB,
  error_code        VARCHAR(40),
  duration_ms       INTEGER,
  expires_at        TIMESTAMPTZ NOT NULL,
  fetched_at        TIMESTAMPTZ,
  answered_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT cnas_submission_answer_shape CHECK (
    (status IN ('answered','failed','expired')) = (answered_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS cnas_submission_patient_idx
  ON tier2.cnas_submission (practice_id, patient_id, created_at DESC);

-- The request is frozen; the status only moves forward; a finished call never
-- changes again.
CREATE OR REPLACE FUNCTION tier2.cnas_submission_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.request_envelope IS DISTINCT FROM OLD.request_envelope
     OR NEW.service_url IS DISTINCT FROM OLD.service_url
     OR NEW.ocsp_url IS DISTINCT FROM OLD.ocsp_url
     OR NEW.cnas_username IS DISTINCT FROM OLD.cnas_username
     OR NEW.operation IS DISTINCT FROM OLD.operation
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.physician_id IS DISTINCT FROM OLD.physician_id
     OR NEW.device_id IS DISTINCT FROM OLD.device_id
     OR NEW.credential_id IS DISTINCT FROM OLD.credential_id
     OR NEW.practice_id IS DISTINCT FROM OLD.practice_id THEN
    RAISE EXCEPTION 'cnas_submission % request is immutable', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('answered','failed','expired') THEN
    RAISE EXCEPTION 'cnas_submission % is already %', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'fetched' AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'cnas_submission % cannot go back to pending', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS cnas_submission_guard ON tier2.cnas_submission;
CREATE TRIGGER cnas_submission_guard
  BEFORE UPDATE ON tier2.cnas_submission
  FOR EACH ROW EXECUTE FUNCTION tier2.cnas_submission_guard();

ALTER TABLE tier2.cnas_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.cnas_submission FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cnas_submission_select_own ON tier2.cnas_submission;
CREATE POLICY cnas_submission_select_own ON tier2.cnas_submission
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

DROP POLICY IF EXISTS cnas_submission_insert_own ON tier2.cnas_submission;
CREATE POLICY cnas_submission_insert_own ON tier2.cnas_submission
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS cnas_submission_update_own ON tier2.cnas_submission;
CREATE POLICY cnas_submission_update_own ON tier2.cnas_submission
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

REVOKE DELETE ON tier2.cnas_submission FROM tier2_worker;
GRANT SELECT, INSERT, UPDATE ON tier2.cnas_submission TO tier2_worker;

-- The agent job that carries a CNAS call (§10.2).
ALTER TABLE tier1.agent_job DROP CONSTRAINT IF EXISTS agent_job_kind_check;
ALTER TABLE tier1.agent_job ADD CONSTRAINT agent_job_kind_check
  CHECK (kind IN ('inventory','prove','cnas_call'));

-- Whether the computer has the cabinet's CAS licence key set (§10.4). A flag
-- only: the key itself never leaves the computer.
ALTER TABLE tier1.agent_device
  ADD COLUMN IF NOT EXISTS licence_set BOOLEAN NOT NULL DEFAULT false;

COMMENT ON TABLE tier2.cnas_submission IS
  'Calls to CNAS SIUI/SIPE made through a clinic computer. Request frozen, response written once.';
