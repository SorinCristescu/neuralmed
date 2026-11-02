-- 0144: Telemedicina, the video booking (ticket #252, plan docs/plans/telemedicina.md T3).
--
-- tier2.teleconsult_acceptances: one row per Teleconsultație, written in the
-- portal when the patient (or the Aparținător, for a Persoană în grijă)
-- accepts the information HG 1133/2022 requires (Anexa 2, art. 3-5; Q-B2).
-- info_version is the template's version (TELECONSULT_INFO_VERSION), so the
-- text they accepted can be shown again. scribe_consent is the separate,
-- optional agreement that the doctor's AI scribe listens to the call (Q-B3);
-- the patient may change it until the call (T6). appointment_id points at
-- tier1.appointments (no cross-schema foreign key, as everywhere).
-- Who sees it: the cabinet's members (it holds no clinical data, and the
-- doctor and the Recepție need to know whether the patient accepted); the
-- portal account that sees the Pacient. Only the portal writes it.
--
-- tier2.portal_fill_identity(): a Teleconsultație needs the patient's CNP
-- (and so the birth date) before the first booking. When the cabinet does
-- not have them, the portal fills ONLY the blanks of that cabinet's record,
-- never overwriting what the cabinet wrote. A narrow SECURITY DEFINER
-- function instead of an UPDATE policy: a policy would open every column.
--
-- tier1.appointments.reminder_t10_sent_at: the memento 10 minutes before a
-- Teleconsultație (Q-B4), claimed by stamping it first, like the 24 h one.
--
-- Additive and idempotent. Run as `postgres`, demo first, then production.

BEGIN;

CREATE TABLE IF NOT EXISTS tier2.teleconsult_acceptances (
  appointment_id            UUID        PRIMARY KEY,
  practice_id               UUID        NOT NULL,
  patient_id                UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  info_version              TEXT        NOT NULL CHECK (char_length(info_version) BETWEEN 1 AND 32),
  accepted_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_by_clerk_user_id TEXT        NOT NULL,
  scribe_consent            BOOLEAN     NOT NULL DEFAULT FALSE,
  scribe_decided_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS teleconsult_acceptances_practice_idx
  ON tier2.teleconsult_acceptances (practice_id, patient_id);

ALTER TABLE tier2.teleconsult_acceptances ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.teleconsult_acceptances FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.teleconsult_acceptances TO tier2_worker;
GRANT UPDATE (scribe_consent, scribe_decided_at) ON tier2.teleconsult_acceptances TO tier2_worker;

DROP POLICY IF EXISTS teleconsult_acceptances_select_practice ON tier2.teleconsult_acceptances;
CREATE POLICY teleconsult_acceptances_select_practice ON tier2.teleconsult_acceptances
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

DROP POLICY IF EXISTS teleconsult_acceptances_select_portal ON tier2.teleconsult_acceptances;
CREATE POLICY teleconsult_acceptances_select_portal ON tier2.teleconsult_acceptances
  FOR SELECT TO tier2_worker
  USING (tier2.portal_patient_at_practice(patient_id, practice_id));

DROP POLICY IF EXISTS teleconsult_acceptances_insert_portal ON tier2.teleconsult_acceptances;
CREATE POLICY teleconsult_acceptances_insert_portal ON tier2.teleconsult_acceptances
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND accepted_by_clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
  );

DROP POLICY IF EXISTS teleconsult_acceptances_scribe_portal ON tier2.teleconsult_acceptances;
CREATE POLICY teleconsult_acceptances_scribe_portal ON tier2.teleconsult_acceptances
  FOR UPDATE TO tier2_worker
  USING (tier2.portal_patient_at_practice(patient_id, practice_id))
  WITH CHECK (tier2.portal_patient_at_practice(patient_id, practice_id));

CREATE OR REPLACE FUNCTION tier2.portal_fill_identity(p_patient UUID, p_cnp TEXT, p_dob DATE)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (p_patient IN (SELECT tier2.portal_patient_ids())) THEN
    RETURN FALSE;
  END IF;
  UPDATE tier2.patients
     SET cnp = COALESCE(cnp, p_cnp),
         cnp_valid = CASE WHEN cnp IS NULL THEN TRUE ELSE cnp_valid END,
         date_of_birth = COALESCE(date_of_birth, p_dob)
   WHERE id = p_patient;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION tier2.portal_fill_identity(UUID, TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.portal_fill_identity(UUID, TEXT, DATE) TO tier2_worker;

ALTER TABLE tier1.appointments
  ADD COLUMN IF NOT EXISTS reminder_t10_sent_at TIMESTAMPTZ;

COMMIT;
