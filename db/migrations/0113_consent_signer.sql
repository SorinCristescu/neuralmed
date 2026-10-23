-- 0113 — who signed a consent (#46).
--
-- A minor (or a patient with an Aparținător) does not consent alone: the
-- Aparținător signs in their name, after ticking a declaration. Until now
-- only form_assignment.completed_by said so; the consent row itself, which
-- the capture gate, the reports and any audit read, did not.
--
--   signed_by        'patient' or 'guardian'; NULL for rows written before
--                    this migration (not known)
--   signer_name      the Aparținător's name as recorded on the Fișă
--   signer_relation  mamă / tată / tutore, as recorded
--
-- Run as `postgres`.

ALTER TABLE tier2.consents
  ADD COLUMN IF NOT EXISTS signed_by TEXT,
  ADD COLUMN IF NOT EXISTS signer_name TEXT,
  ADD COLUMN IF NOT EXISTS signer_relation TEXT;

ALTER TABLE tier2.consents DROP CONSTRAINT IF EXISTS consents_signed_by_check;
ALTER TABLE tier2.consents ADD CONSTRAINT consents_signed_by_check
  CHECK (signed_by IS NULL OR signed_by IN ('patient', 'guardian'));

-- A patient signs for themselves: no signer name or relation on their row.
ALTER TABLE tier2.consents DROP CONSTRAINT IF EXISTS consents_signer_is_guardian_check;
ALTER TABLE tier2.consents ADD CONSTRAINT consents_signer_is_guardian_check
  CHECK (signed_by = 'guardian' OR (signer_name IS NULL AND signer_relation IS NULL));
