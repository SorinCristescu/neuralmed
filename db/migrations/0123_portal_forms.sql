-- 0123: the patient portal fills its forms (ticket #88, spec #66).
--
-- A Cont de pacient completes the forms its Pacienți owe (the holder's and
-- those of its Persoane în grijă, portal_patient_ids(), 0120) from the
-- portal, in the account's OWN context: the database, not only the server
-- code, decides what it may write. Until now the portal could only READ its
-- assignments (form_assignment_select_portal, 0069); the answers went through
-- the e-mail link under the system context.
--
--   intake_responses_insert_portal   the answers to an assignment that is the
--                                    account's, still open, fillable remotely,
--                                    on that assignment's own practice and
--                                    appointment;
--   form_assignment_update_portal    that assignment, and only to mark it
--                                    completed through the portal by the
--                                    patient or their Aparținător.
--
-- A consent signed in the portal already has its policy
-- (consents_insert_portal, 0073: method 'portal'). An in-office assignment
-- stays the cabinet's: both policies refuse it, and the CHECK
-- form_assignment_in_office_channel (0069) refuses a 'portal' completion too.
--
-- Run as `postgres`.

DROP POLICY IF EXISTS intake_responses_insert_portal ON tier2.intake_responses;
CREATE POLICY intake_responses_insert_portal ON tier2.intake_responses
  FOR INSERT TO tier2_worker
  WITH CHECK (
    assignment_ref IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM tier2.form_assignment a
      WHERE a.id = intake_responses.assignment_ref
        AND a.patient_id IN (SELECT tier2.portal_patient_ids())
        AND a.practice_id = intake_responses.practice_id
        AND a.appointment_ref = intake_responses.appointment_ref
        AND a.status IN ('pending', 'in_progress')
        AND NOT a.in_office_only
    )
  );

DROP POLICY IF EXISTS form_assignment_update_portal ON tier2.form_assignment;
CREATE POLICY form_assignment_update_portal ON tier2.form_assignment
  FOR UPDATE TO tier2_worker
  USING (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND status IN ('pending', 'in_progress')
    AND NOT in_office_only
  )
  WITH CHECK (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND NOT in_office_only
    AND status = 'completed'
    AND channel = 'portal'
    AND completed_by IN ('patient', 'guardian')
  );
