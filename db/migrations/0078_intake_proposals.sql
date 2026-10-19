-- 0078_intake_proposals.sql
--
-- A patient-filled form (pre-consultation intake, invitation link, kiosk) can
-- propose identity / insurance changes (forms/record-targets.ts). Those
-- submissions run in the member-less SYSTEM practice context — the patient is
-- not signed in to the portal — so the portal insert policy (0070/0073, keyed
-- on portal_patient_ids()) never matches and the insert was refused.
--
-- This arm lets the practice context insert, with the SAME pins the portal arm
-- has: a submission is pending and unreviewed. A decision still only happens
-- through the review policy (UPDATE), which names a member.
--
-- Run as `postgres`.
DROP POLICY IF EXISTS patient_proposed_update_insert_practice ON tier2.patient_proposed_update;
CREATE POLICY patient_proposed_update_insert_practice ON tier2.patient_proposed_update
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );
