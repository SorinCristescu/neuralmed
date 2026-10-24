-- 0117 — «Fără email» (#75, spec #65).
--
-- The email is one of the Câmpuri minime. The one exception is a person
-- who truly has no email: Recepția ticks «Fără email» and says why, and the
-- Fișă shows it, so everyone knows the patient gets nothing automatically.
-- A patient with neither an email nor this mark is one the cabinet still
-- has to ask: they are in the «Lipsește emailul» list in Pacienți.
--
--   no_email_reason  why the patient has no email, as Recepția wrote it;
--                    NULL for a patient with an email, or one not asked yet
--
-- An email recorded later (on the Fișă, an accepted Propunere de
-- modificare, a merge) clears the mark: the trigger below sees to it on
-- every path, so a patient is never both «Fără email» and emailed.
--
-- Run as `postgres`.

ALTER TABLE tier2.patients
  ADD COLUMN IF NOT EXISTS no_email_reason TEXT;

ALTER TABLE tier2.patients DROP CONSTRAINT IF EXISTS patients_no_email_reason_check;
ALTER TABLE tier2.patients ADD CONSTRAINT patients_no_email_reason_check
  CHECK (no_email_reason IS NULL OR length(btrim(no_email_reason)) BETWEEN 1 AND 200);

CREATE OR REPLACE FUNCTION tier2.patients_clear_no_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NULLIF(btrim(NEW.email), '') IS NOT NULL THEN
    NEW.no_email_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS patients_clear_no_email ON tier2.patients;
CREATE TRIGGER patients_clear_no_email
  BEFORE INSERT OR UPDATE OF email, no_email_reason ON tier2.patients
  FOR EACH ROW EXECUTE FUNCTION tier2.patients_clear_no_email();
