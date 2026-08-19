-- 0070_portal_declarations.sql
--
-- W10 / spec Phase J: the patient portal's write surface.
-- Spec: docs/patient-record-implementation-en.md §3.6 (:503-517), §10 (:1068-1096),
-- Phase J gate (:1160).
--
-- ── THE ONE BOUNDARY THIS MIGRATION EXISTS TO DRAW ─────────────────────────
-- §10.3: "Patient input creates DECLARATIONS, never confirmed record — it does
-- not write to visit_* clinical fields, does not modify a confirmed row, and
-- does not touch another patient's data."
--
-- Every policy below is that sentence, split into three enforceable parts:
--
--   never confirmed        → the INSERT policies force source='patient_declared'
--                            AND confirmed_by IS NULL. A patient cannot insert
--                            a row that claims a physician confirmed it, so
--                            "unconfirmed" is not a default anyone can forget.
--   never a clinical field → there is NO portal policy on tier2.visit_note_field,
--                            visit_vitals, visit_diagnosis, notes,
--                            prescription_line. Their absence is the
--                            enforcement; a portal request simply has no arm to
--                            match.
--   never another patient  → patient_id IN (SELECT tier2.portal_patient_ids()),
--                            the 0046 set-returning function, on every policy.
--
-- ── ⚠️ WHY A PATIENT MAY NOT *UPDATE* THEIR OWN DECLARATIONS ───────────────
-- There is deliberately no portal UPDATE policy on any cumulative table. It
-- looks like an omission and it is the point: once a physician has confirmed a
-- declared allergy, letting the patient edit the row would mutate confirmed
-- clinical record through the portal — exactly what §10.3 forbids. A patient
-- who wants to correct something INSERTS a correction (a new row, or a
-- proposed update below); the physician reconciles. Add-only, like every other
-- clinical surface in this product.
--
-- ── 🔴 THE DELIBERATE EXCEPTION, RESTATED ──────────────────────────────────
-- §10.3: "a declared allergy is surfaced at prescribing while still
-- unconfirmed, visibly marked as such. Safety signals are not gated behind
-- confirmation." Nothing here changes that — listAllergiesForPrescribing
-- (W3, features/patients/server/allergies.ts) has no confirmed_at predicate
-- and must never grow one. This migration only lets the patient create the
-- row that function already knows how to surface.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- tier2.patient_proposed_update — changes that must NOT write directly (§3.6)
-- ---------------------------------------------------------------------------
-- ⚠️ WHY THIS TABLE EXISTS ALONGSIDE DIRECT DECLARATIONS. §10.2 has two kinds
-- of patient action and they need different mechanics:
--
--   a DECLARATION (allergy, medication, condition) writes a real row marked
--     patient_declared and unconfirmed — because a declared allergy must reach
--     the prescribing surface IMMEDIATELY, before any physician sees it;
--
--   a PROPOSAL (name, CNP, date of birth) writes here instead — because
--     identity is what every other record is keyed to, and a patient editing
--     their own CNP in place could silently re-point their entire record.
--
-- The distinction is safety in one direction and integrity in the other, and
-- collapsing them either way loses one of the two.
CREATE TABLE IF NOT EXISTS tier2.patient_proposed_update (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id    UUID NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  practice_id   UUID NOT NULL,
  target        TEXT NOT NULL CHECK (target IN (
    'allergy', 'medication', 'history', 'demographics', 'supplement'
  )),
  payload       JSONB NOT NULL,
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status        TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected')),
  reviewed_by   UUID,
  reviewed_at   TIMESTAMPTZ,
  review_note   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- A decision names a person and a time, or it has not been made.
  CONSTRAINT patient_proposed_update_review_is_paired CHECK (
    status = 'pending'
    OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  -- A rejection must say why. The patient is told, and "rejected" with no
  -- reason is indistinguishable from "ignored".
  CONSTRAINT patient_proposed_update_rejection_is_explained CHECK (
    status <> 'rejected'
    OR (review_note IS NOT NULL AND length(btrim(review_note)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS patient_proposed_update_pending_idx
  ON tier2.patient_proposed_update (practice_id, submitted_at DESC)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS patient_proposed_update_patient_idx
  ON tier2.patient_proposed_update (patient_id, submitted_at DESC);

DROP TRIGGER IF EXISTS patient_proposed_update_set_updated_at ON tier2.patient_proposed_update;
CREATE TRIGGER patient_proposed_update_set_updated_at
  BEFORE UPDATE ON tier2.patient_proposed_update
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.patient_proposed_update ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_proposed_update FORCE  ROW LEVEL SECURITY;

-- Practice side: see and decide.
DROP POLICY IF EXISTS patient_proposed_update_select ON tier2.patient_proposed_update;
CREATE POLICY patient_proposed_update_select ON tier2.patient_proposed_update
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

DROP POLICY IF EXISTS patient_proposed_update_review ON tier2.patient_proposed_update;
CREATE POLICY patient_proposed_update_review ON tier2.patient_proposed_update
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- Patient side: propose and read own. NO update arm — a patient cannot decide
-- their own proposal, and cannot edit one after submitting it (which would let
-- them change what a physician already read).
DROP POLICY IF EXISTS patient_proposed_update_select_portal ON tier2.patient_proposed_update;
CREATE POLICY patient_proposed_update_select_portal ON tier2.patient_proposed_update
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY IF EXISTS patient_proposed_update_insert_portal ON tier2.patient_proposed_update;
CREATE POLICY patient_proposed_update_insert_portal ON tier2.patient_proposed_update
  FOR INSERT TO tier2_worker
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    -- A patient's submission is pending. Full stop.
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

GRANT SELECT, INSERT, UPDATE ON tier2.patient_proposed_update TO tier2_worker;

-- ---------------------------------------------------------------------------
-- Portal declaration policies on the W3 cumulative tables
-- ---------------------------------------------------------------------------
-- ⚠️ EACH INSERT POLICY PINS source AND confirmed_by IN THE POLICY ITSELF.
-- The application also sets them, but an application is a place to forget;
-- the policy is not. A portal request that tried to insert
-- source='physician', or a row pre-marked confirmed, is refused by the
-- database with no code path to review.

DROP POLICY IF EXISTS patient_allergy_select_portal ON tier2.patient_allergy;
CREATE POLICY patient_allergy_select_portal ON tier2.patient_allergy
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY IF EXISTS patient_allergy_insert_portal ON tier2.patient_allergy;
CREATE POLICY patient_allergy_insert_portal ON tier2.patient_allergy
  FOR INSERT TO tier2_worker
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND source = 'patient_declared'
    AND confirmed_by IS NULL
    AND confirmed_at IS NULL
  );

DROP POLICY IF EXISTS patient_history_select_portal ON tier2.patient_history_item;
CREATE POLICY patient_history_select_portal ON tier2.patient_history_item
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY IF EXISTS patient_history_insert_portal ON tier2.patient_history_item;
CREATE POLICY patient_history_insert_portal ON tier2.patient_history_item
  FOR INSERT TO tier2_worker
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND source = 'patient_declared'
    AND confirmed_by IS NULL
    AND confirmed_at IS NULL
  );

DROP POLICY IF EXISTS patient_medication_select_portal ON tier2.patient_medication;
CREATE POLICY patient_medication_select_portal ON tier2.patient_medication
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY IF EXISTS patient_medication_insert_portal ON tier2.patient_medication;
CREATE POLICY patient_medication_insert_portal ON tier2.patient_medication
  FOR INSERT TO tier2_worker
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND source = 'patient_declared'
    AND confirmed_by IS NULL
    AND confirmed_at IS NULL
  );

DROP POLICY IF EXISTS patient_supplement_select_portal ON tier2.patient_supplement;
CREATE POLICY patient_supplement_select_portal ON tier2.patient_supplement
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY IF EXISTS patient_supplement_insert_portal ON tier2.patient_supplement;
CREATE POLICY patient_supplement_insert_portal ON tier2.patient_supplement
  FOR INSERT TO tier2_worker
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND source = 'patient_declared'
    -- ⚠️ No confirmed_by/confirmed_at clause here, because the TABLE has no
    -- such columns (0060:199-214) — and that absence is itself a safety
    -- property, not an oversight. W3's exit criterion is "supplements cannot
    -- reach a prescription field": a supplement has no confirmation lifecycle
    -- because there is no state in which it becomes prescribable. Adding the
    -- columns to make this policy symmetrical with the others would create
    -- exactly the pathway the separation exists to prevent.
  );

-- ---------------------------------------------------------------------------
-- Patient uploads — the policy W7 deliberately deferred to here
-- ---------------------------------------------------------------------------
-- 0067's header: "signed_consent belongs to the practice, and patient_upload
-- arrives through the portal under a PATIENT context that this policy set has
-- no arm for. Those policies belong with the code that creates such rows
-- (W10, the patient portal)." This is W10.
--
-- 🔴 §10.2: an upload lands "with reviewed_at IS NULL — NOT CLINICAL DATA
-- UNTIL REVIEWED", and §10.3: "visibly marked as unreviewed". The policy pins
-- both the kind and the unreviewed state, so a portal upload cannot arrive
-- pre-marked as reviewed by its own uploader.
DROP POLICY IF EXISTS lab_documents_select_portal ON tier2.lab_documents;
CREATE POLICY lab_documents_select_portal ON tier2.lab_documents
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

DROP POLICY IF EXISTS lab_documents_insert_portal ON tier2.lab_documents;
CREATE POLICY lab_documents_insert_portal ON tier2.lab_documents
  FOR INSERT TO tier2_worker
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND kind = 'patient_upload'
    AND source = 'patient_portal'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

-- ---------------------------------------------------------------------------
-- Consents — grant and revoke from the portal (§10.2)
-- ---------------------------------------------------------------------------
-- The SELECT arm already exists (0032/0046). This adds the write arms.
--
-- ⚠️ INSERT ONLY FOR GRANTING; UPDATE ONLY FOR REVOKING. A patient may set
-- revoked_at on their own consent and change nothing else — the WITH CHECK
-- cannot express "only this column changed", so the application layer narrows
-- the statement and this policy narrows WHO. Method is pinned to 'portal':
-- a portal request must not be able to record itself as an in-office signature.
DROP POLICY IF EXISTS consents_insert_portal ON tier2.consents;
CREATE POLICY consents_insert_portal ON tier2.consents
  FOR INSERT TO tier2_worker
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND method = 'portal'
    AND revoked_at IS NULL
  );

DROP POLICY IF EXISTS consents_revoke_portal ON tier2.consents;
CREATE POLICY consents_revoke_portal ON tier2.consents
  FOR UPDATE TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()))
  WITH CHECK (patient_id IN (SELECT tier2.portal_patient_ids()));

-- ---------------------------------------------------------------------------
-- 🔴 WHAT IS ABSENT, AND IS ABSENT ON PURPOSE
-- ---------------------------------------------------------------------------
-- No portal policy is created on:
--   tier2.visit_note_field   — the mutable clinical draft
--   tier2.visit_vitals
--   tier2.visit_diagnosis
--   tier2.notes / note_amendments
--   tier2.prescriptions / prescription_line
--   tier2.referral_letters / medical_certificate
--   tier2.tasks
--
-- §10.3's "does not write to visit_* clinical fields" is enforced by the
-- ABSENCE of an arm to match, not by a check that could be relaxed. RLS is
-- deny-by-default, so a portal request against any of these returns zero rows
-- and inserts nothing — there is no code path to review because there is no
-- code path.
--
-- If a future package needs one of these visible to a patient, it must add the
-- policy deliberately, which is the point.
