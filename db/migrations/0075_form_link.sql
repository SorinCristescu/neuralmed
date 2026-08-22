-- 0075_form_link.sql
--
-- The invitation link becomes a real surface.
--
-- Migration 0069 built the assignment engine and mints a `patient_invitation`
-- token — and nothing has ever accepted one. There is no route, `sent_at` is
-- never written, and the only surface that can complete an assignment (the
-- kiosk) stores no answers at all. A practice can therefore SEE that a patient
-- owes a GDPR consent and has no way to obtain it.
--
-- This migration adds the three things the link needs and nothing else:
--   1. 'link' as a consent method and as an assignment channel;
--   2. a home for the answers — the EXISTING intake_responses table, not a new
--      one (see below);
--   3. the unique-constraint swap that lets one table serve both the legacy
--      appointment-scoped intake and the new assignment-scoped forms.
--
-- ⚠️ WHY NOT A NEW ANSWERS TABLE. tier2.intake_responses already carries the
-- submit TAIL that matters clinically: projectIntakeDeclarations (folds
-- declarations into the cumulative record) and escalateRedFlags (raises a
-- physician task). A parallel table would have silently skipped both, so an
-- allergy declared through the new link would never reach the prescribing
-- surface — reintroducing audit finding X-2. One table, one tail, three
-- surfaces (intake token, link, kiosk).
--
-- ⚠️ form_assignment_in_office_channel IS DELIBERATELY LEFT ALONE. It still
-- admits only 'kiosk' and 'staff_assisted', which is what makes it structurally
-- impossible to complete the audio-recording consent from a link (Law 46/2003,
-- IN_OFFICE_ONLY_CONSENTS in features/onboarding/rules.ts). The application
-- also filters those assignments out of the link listing — the CHECK is the
-- backstop, the filter is the user-facing guard.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- 1. 'link' is a way to consent, and a channel an assignment can complete on
-- ---------------------------------------------------------------------------
-- A tokenized link is none of portal/in_office/whatsapp: the patient is not
-- signed in (no portal), not at the desk (not in_office), and the message that
-- carried the link is not where they agreed (not whatsapp). Recording it as any
-- of those three would misstate HOW consent was obtained, which is exactly the
-- fact an audit asks for.
ALTER TABLE tier2.consents DROP CONSTRAINT consents_method_check;
ALTER TABLE tier2.consents ADD CONSTRAINT consents_method_check
  CHECK (method IN ('portal', 'in_office', 'whatsapp', 'link'));

ALTER TABLE tier2.form_assignment DROP CONSTRAINT form_assignment_channel_check;
ALTER TABLE tier2.form_assignment ADD CONSTRAINT form_assignment_channel_check
  CHECK (channel IS NULL OR channel IN ('portal', 'kiosk', 'staff_assisted', 'link'));

-- ---------------------------------------------------------------------------
-- 2. Answers can belong to an ASSIGNMENT, not only to an appointment
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.intake_responses
  ADD COLUMN assignment_ref UUID REFERENCES tier2.form_assignment(id);

COMMENT ON COLUMN tier2.intake_responses.assignment_ref IS
  'Set when the answers came from a form_assignment (link or kiosk). NULL for '
  'the legacy appointment-scoped intake token, which predates assignments.';

-- The old constraint said "one intake per appointment", which is right for the
-- legacy token and wrong the moment an appointment carries several assigned
-- forms. Split it: legacy rows keep the old rule, assignment rows get one row
-- per assignment (a form is answered once).
ALTER TABLE tier2.intake_responses DROP CONSTRAINT intake_responses_appointment_unique;

CREATE UNIQUE INDEX intake_responses_legacy_unique
  ON tier2.intake_responses (practice_id, appointment_ref)
  WHERE assignment_ref IS NULL;

CREATE UNIQUE INDEX intake_responses_assignment_unique
  ON tier2.intake_responses (assignment_ref)
  WHERE assignment_ref IS NOT NULL;

-- No new RLS policies: intake_responses keeps its practice-scoped SELECT and
-- INSERT from 0030, which is exactly the grant a system-context submit needs.
-- Adding a table would have meant a new policy set to review; extending this
-- one inherits the reviewed ones.
