-- 0111 — a Cabinet may only link a Pacient it already sees (#5, ADR 0001).
--
-- The Pacient–Cabinet link (tier2.practice_patient) is a branch of
-- tier2.patient_visible, so writing one grants the whole Fișă. 0061 guarded
-- the INSERT only by practice_id, on the reasoning that a Cabinet can claim a
-- link only for itself. That is not enough: a Cabinet that knows another
-- Cabinet's patient id could link it to itself and read the Fișă. The UPDATE
-- had the same hole through patient_id: repoint an own link onto the guessed
-- id.
--
-- Now:
--   INSERT needs the Pacient to be visible already. Registering a Pacient and
--   linking it in one transaction still works: the registrar branch of
--   patient_visible sees the row inserted earlier in that transaction.
--   UPDATE needs the Cabinet to hold a link to the row's patient already, so
--   pausing and reactivating its own link still works, but patient_id cannot
--   move onto a Pacient the Cabinet has no link to.
--
-- Unaffected: the demo seed and "Pacient nou" register the patient first in
-- the same transaction; merge_patients is SECURITY DEFINER; the portal and
-- portability grants never write this table.
--
-- Run as `postgres`.

-- Read the table without recursing into its own policies. During an UPDATE's
-- WITH CHECK the function still sees the row as it was before the update.
-- Unlike the last branch of patient_visible it ignores status on purpose, so
-- a paused link can be reactivated.
CREATE OR REPLACE FUNCTION tier2.practice_links_patient(p_patient UUID)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM tier2.practice_patient pp
    WHERE pp.patient_id = p_patient
      AND pp.practice_id =
          NULLIF(current_setting('app.practice_id', true), '')::uuid
  );
$$;

REVOKE EXECUTE ON FUNCTION tier2.practice_links_patient(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.practice_links_patient(UUID) TO tier2_worker;

DROP POLICY IF EXISTS practice_patient_insert ON tier2.practice_patient;
CREATE POLICY practice_patient_insert ON tier2.practice_patient
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS practice_patient_update ON tier2.practice_patient;
CREATE POLICY practice_patient_update ON tier2.practice_patient
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.practice_links_patient(patient_id)
  );
