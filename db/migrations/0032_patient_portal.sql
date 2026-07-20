-- 0032: patient portal own-data access (TASK-059, FR-025).
--
-- A THIRD session shape joins practice and system contexts: the PATIENT
-- context sets ONLY app.patient_clerk_id (+ the Clerk-verified identifiers
-- used once, at binding). Practice/member variables stay empty, so every
-- existing practice-scoped policy denies — the patient plane can never see
-- another patient's rows, or reach staff surfaces.
--
--   app.patient_clerk_id   — Clerk user id, server-verified (auth())
--   app.patient_phone_hash — sha256 hex of a VERIFIED E.164 phone (bind only)
--   app.patient_email      — lowercased VERIFIED email (bind only)
--
-- Binding (patients.clerk_user_id, one-time): an UPDATE may claim a row only
-- while it is unbound AND a verified identifier matches; the new value must
-- be the caller's own Clerk id. clerk_user_id UNIQUE backstops double-binds.

-- Own patient row: the Clerk id resolved to a patient id, RLS-safely.
-- SECURITY DEFINER so child-table policies don't recurse into patients RLS.
CREATE OR REPLACE FUNCTION tier2.portal_patient_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM tier2.patients
  WHERE clerk_user_id IS NOT NULL
    AND clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
$$;

-- patients: read own row; bind own row once.
CREATE POLICY patients_select_self ON tier2.patients
  FOR SELECT TO tier2_worker
  USING (
    clerk_user_id IS NOT NULL
    AND clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
  );

-- An UPDATE whose WHERE reads existing values must ALSO pass a SELECT
-- policy (Postgres RLS) — without this, the unbound row is invisible and
-- the bind can never fire. Scope is identical to the bind policy: only the
-- row a VERIFIED identifier matches, only while unbound.
CREATE POLICY patients_select_bind_candidate ON tier2.patients
  FOR SELECT TO tier2_worker
  USING (
    clerk_user_id IS NULL
    AND NULLIF(current_setting('app.patient_clerk_id', true), '') IS NOT NULL
    AND (
      (phone_hash IS NOT NULL
        AND phone_hash = NULLIF(current_setting('app.patient_phone_hash', true), ''))
      OR (email IS NOT NULL
        AND lower(email) = NULLIF(current_setting('app.patient_email', true), ''))
    )
  );

CREATE POLICY patients_bind_portal ON tier2.patients
  FOR UPDATE TO tier2_worker
  USING (
    clerk_user_id IS NULL
    AND NULLIF(current_setting('app.patient_clerk_id', true), '') IS NOT NULL
    AND (
      (phone_hash IS NOT NULL
        AND phone_hash = NULLIF(current_setting('app.patient_phone_hash', true), ''))
      OR (email IS NOT NULL
        AND lower(email) = NULLIF(current_setting('app.patient_email', true), ''))
    )
  )
  WITH CHECK (
    clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
  );

-- Own-data reads (FR-025): visits, summaries, prescriptions, consents.
-- Notes stay physician-owned — the patient-facing artifact is the summary.
CREATE POLICY visits_select_portal ON tier2.visits
  FOR SELECT TO tier2_worker
  USING (patient_id = tier2.portal_patient_id());

CREATE POLICY visit_summaries_select_portal ON tier2.visit_summaries
  FOR SELECT TO tier2_worker
  USING (patient_id = tier2.portal_patient_id());

CREATE POLICY prescriptions_select_portal ON tier2.prescriptions
  FOR SELECT TO tier2_worker
  USING (patient_id = tier2.portal_patient_id());

CREATE POLICY consents_select_portal ON tier2.consents
  FOR SELECT TO tier2_worker
  USING (patient_id = tier2.portal_patient_id());
