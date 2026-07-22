-- W6 / TASK-118+119: cross-org patient portability — identity links +
-- consent-scoped sharing. Design + legal frame: docs/decisions/
-- patient-portability.md. The FEATURE ships dark (PORTABILITY_ENABLED);
-- this schema is inert without the surfaces.

-- ---------------------------------------------------------------------------
-- 1. Identity: one portal identity may now bind ONE patient row PER
--    practice (was: one row globally).
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.patients DROP CONSTRAINT patients_clerk_user_id_key;
CREATE UNIQUE INDEX patients_practice_clerk_unique
  ON tier2.patients (created_by_practice_id, clerk_user_id)
  WHERE clerk_user_id IS NOT NULL;

-- All rows bound to the calling portal identity (replaces the scalar
-- portal_patient_id(), which silently returned ONE arbitrary row once
-- multiple binds exist).
CREATE OR REPLACE FUNCTION tier2.portal_patient_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM tier2.patients
  WHERE clerk_user_id IS NOT NULL
    AND clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
$$;

-- Re-point the portal read policies at the set-returning function.
DROP POLICY visits_select_portal ON tier2.visits;
CREATE POLICY visits_select_portal ON tier2.visits
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY visit_summaries_select_portal ON tier2.visit_summaries;
CREATE POLICY visit_summaries_select_portal ON tier2.visit_summaries
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY prescriptions_select_portal ON tier2.prescriptions;
CREATE POLICY prescriptions_select_portal ON tier2.prescriptions
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY consents_select_portal ON tier2.consents;
CREATE POLICY consents_select_portal ON tier2.consents
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP FUNCTION tier2.portal_patient_id();

-- tier1 mirror of the links (platform/user_accounts side; no PHI).
CREATE TABLE tier1.user_account_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES tier1.user_accounts(id) ON DELETE CASCADE,
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  patient_ref UUID NOT NULL,               -- opaque tier2.patients.id
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, practice_id),
  UNIQUE (practice_id, patient_ref)
);

-- ---------------------------------------------------------------------------
-- 2. Consent-scoped sharing: record_grants (tier2).
--    INSERT/revoke: the PATIENT (portal context) only — no practice can
--    grant itself access. v1 scope: visit summaries only.
-- ---------------------------------------------------------------------------
CREATE TABLE tier2.record_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES tier2.patients(id),  -- the GRANTOR-side row
  grantor_practice_id UUID NOT NULL,
  grantee_practice_id UUID NOT NULL,
  scope VARCHAR(20) NOT NULL DEFAULT 'summaries'
    CHECK (scope IN ('summaries')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  CHECK (grantor_practice_id <> grantee_practice_id),
  UNIQUE (patient_id, grantor_practice_id, grantee_practice_id)
);

CREATE INDEX record_grants_grantee_idx
  ON tier2.record_grants (grantee_practice_id) WHERE revoked_at IS NULL;

ALTER TABLE tier2.record_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.record_grants FORCE ROW LEVEL SECURITY;

-- Patient: sees, creates, and REVOKES (stamps) their own grants — no
-- DELETE policy anywhere: revocation is audit-shaped, history stays.
CREATE POLICY record_grants_patient_select ON tier2.record_grants
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

CREATE POLICY record_grants_patient_insert ON tier2.record_grants
  FOR INSERT TO tier2_worker
  WITH CHECK (patient_id IN (SELECT tier2.portal_patient_ids()));

CREATE POLICY record_grants_patient_update ON tier2.record_grants
  FOR UPDATE TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()))
  WITH CHECK (patient_id IN (SELECT tier2.portal_patient_ids()));

-- Practices: each side SEES grants naming it (transparency both ways);
-- neither can create or edit them (no INSERT/UPDATE policy for members).
CREATE POLICY record_grants_practice_select ON tier2.record_grants
  FOR SELECT TO tier2_worker
  USING (
    NULLIF(current_setting('app.practice_id', true), '')::uuid
      IN (grantor_practice_id, grantee_practice_id)
  );

-- ---------------------------------------------------------------------------
-- 3. The cross-org read: a GRANTEE practice context may read the grantor's
--    visit SUMMARIES for exactly the granted patient, while the grant is
--    live. Nothing else crosses (notes/prescriptions/audio have no such
--    policy — v1 scope is structural).
-- ---------------------------------------------------------------------------
CREATE POLICY visit_summaries_select_granted ON tier2.visit_summaries
  FOR SELECT TO tier2_worker
  USING (
    EXISTS (
      SELECT 1 FROM tier2.record_grants g
      WHERE g.patient_id = visit_summaries.patient_id
        AND g.grantor_practice_id = visit_summaries.practice_id
        AND g.grantee_practice_id =
              NULLIF(current_setting('app.practice_id', true), '')::uuid
        AND g.scope = 'summaries'
        AND g.revoked_at IS NULL
    )
  );

GRANT SELECT, INSERT, UPDATE ON tier2.record_grants TO tier2_worker;
