-- 0101 — a consent obtained on paper or verbally, recorded by the cabinet
-- (docs/plans/formulare-pacient-e2e.md, Pas 4).
--
-- The PATIENT agreed (completed_by stays 'patient', so the 0071 rule that a
-- consent is never completed by staff holds); the cabinet only records HOW:
-- 'paper' (a signed sheet) or 'verbal'. Both happen at the cabinet, so the
-- in-office-only recording consent (Law 46/2003) may close on them too.
--
-- Run as `postgres`.

ALTER TABLE tier2.consents DROP CONSTRAINT IF EXISTS consents_method_check;
ALTER TABLE tier2.consents ADD CONSTRAINT consents_method_check
  CHECK (method IN ('portal', 'in_office', 'whatsapp', 'link', 'paper', 'verbal'));

ALTER TABLE tier2.form_assignment DROP CONSTRAINT IF EXISTS form_assignment_channel_check;
ALTER TABLE tier2.form_assignment ADD CONSTRAINT form_assignment_channel_check
  CHECK (channel IS NULL OR channel IN ('portal', 'kiosk', 'staff_assisted', 'link', 'paper', 'verbal'));

ALTER TABLE tier2.form_assignment DROP CONSTRAINT IF EXISTS form_assignment_in_office_channel;
ALTER TABLE tier2.form_assignment ADD CONSTRAINT form_assignment_in_office_channel
  CHECK (NOT in_office_only OR channel IS NULL OR channel IN ('kiosk', 'staff_assisted', 'paper', 'verbal'));
