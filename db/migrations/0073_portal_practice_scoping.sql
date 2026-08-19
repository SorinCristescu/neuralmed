-- 0073_portal_practice_scoping.sql
--
-- W10 UI (plan phase C): close the practice-scoping gap in the portal write
-- policies.
--
-- ── THE GAP, DEMONSTRATED BEFORE IT WAS CLOSED ─────────────────────────────
-- 0070's portal INSERT policies scope by PATIENT only:
--
--     WITH CHECK (patient_id IN (SELECT tier2.portal_patient_ids())
--                 AND source = 'patient_declared' AND confirmed_by IS NULL)
--
-- Nothing constrains `practice_id`. A portal request could therefore write a
-- declaration into the record of a practice the patient has never visited, and
-- that practice's practice-scoped SELECT would show it. The test
-- tests/isolation/portal-declaration-actions.test.ts exercises exactly this
-- and asserted it succeeded — the gap is measured, not hypothesised.
--
-- 🔴 THE CONSENT CASE IS WORSE THAN THE DECLARATION CASE. tier2.consents is one
-- of the four branches of tier2.patient_visible() (0061:192-196), so a consent
-- granted to an arbitrary practice does not merely add a row — it MANUFACTURES
-- visibility of that patient to that practice. A patient could make their whole
-- record readable by a cabinet that never treated them, by accident or by a
-- forged practiceId in a POST.
--
-- The application layer already checks this (portal/server/practices.ts, called
-- by every action in declaration-actions.ts). This migration is the belt to
-- that braces: after it, the check cannot be forgotten by a future action, and
-- a direct POST that skips the action layer entirely is still refused.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- Is this portal caller actually a patient of this practice?
-- ---------------------------------------------------------------------------
-- Mirrors tier2.patient_visible() from the PATIENT's side. SECURITY DEFINER for
-- the same reason portal_patient_ids() is: the child-table policies must not
-- recurse into the parents' own RLS.
--
-- ⚠️ The branches deliberately EXCLUDE the table being written to. Reading
-- "is there a consent for this practice" while inserting a consent would make
-- the first consent impossible and every subsequent one trivially allowed —
-- so the branches are registration, a visit, and an active practice_patient
-- link, all of which are established by the PRACTICE, never by the patient.
CREATE OR REPLACE FUNCTION tier2.portal_patient_at_practice(
  p_patient UUID,
  p_practice UUID
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_patient IN (SELECT tier2.portal_patient_ids())
     AND (
       EXISTS (
         SELECT 1 FROM tier2.patients p
         WHERE p.id = p_patient AND p.created_by_practice_id = p_practice
       ) OR EXISTS (
         SELECT 1 FROM tier2.visits v
         WHERE v.patient_id = p_patient AND v.practice_id = p_practice
       ) OR EXISTS (
         SELECT 1 FROM tier2.practice_patient pp
         WHERE pp.patient_id = p_patient
           AND pp.practice_id = p_practice
           AND pp.status = 'active'
       )
     );
$$;

REVOKE EXECUTE ON FUNCTION tier2.portal_patient_at_practice(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.portal_patient_at_practice(UUID, UUID) TO tier2_worker;

-- ---------------------------------------------------------------------------
-- Re-point the portal INSERT policies at it
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS patient_allergy_insert_portal ON tier2.patient_allergy;
CREATE POLICY patient_allergy_insert_portal ON tier2.patient_allergy
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND source = 'patient_declared'
    AND confirmed_by IS NULL
    AND confirmed_at IS NULL
  );

DROP POLICY IF EXISTS patient_history_insert_portal ON tier2.patient_history_item;
CREATE POLICY patient_history_insert_portal ON tier2.patient_history_item
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND source = 'patient_declared'
    AND confirmed_by IS NULL
    AND confirmed_at IS NULL
  );

DROP POLICY IF EXISTS patient_medication_insert_portal ON tier2.patient_medication;
CREATE POLICY patient_medication_insert_portal ON tier2.patient_medication
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND source = 'patient_declared'
    AND confirmed_by IS NULL
    AND confirmed_at IS NULL
  );

DROP POLICY IF EXISTS patient_supplement_insert_portal ON tier2.patient_supplement;
CREATE POLICY patient_supplement_insert_portal ON tier2.patient_supplement
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND source = 'patient_declared'
  );

DROP POLICY IF EXISTS patient_proposed_update_insert_portal ON tier2.patient_proposed_update;
CREATE POLICY patient_proposed_update_insert_portal ON tier2.patient_proposed_update
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

-- 🔴 The consent case — the one that manufactures visibility. See the header.
DROP POLICY IF EXISTS consents_insert_portal ON tier2.consents;
CREATE POLICY consents_insert_portal ON tier2.consents
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND method = 'portal'
    AND revoked_at IS NULL
  );

-- Uploads too: a document is content, and content belongs to a practice the
-- patient actually attends.
DROP POLICY IF EXISTS lab_documents_insert_portal ON tier2.lab_documents;
CREATE POLICY lab_documents_insert_portal ON tier2.lab_documents
  FOR INSERT TO tier2_worker
  WITH CHECK (
    tier2.portal_patient_at_practice(patient_id, practice_id)
    AND kind = 'patient_upload'
    AND source = 'patient_portal'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

-- ⚠️ REVOCATION IS DELIBERATELY NOT NARROWED. consents_revoke_portal still
-- scopes by patient alone: withdrawal must never be harder than granting
-- (GDPR Art. 7(3)), and a patient whose practice link has since lapsed must
-- still be able to withdraw a consent they gave while it held.
