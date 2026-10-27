-- 0121: the Aparținător's own email (ticket #84, spec #66).
--
-- Until now a minor's Fișă had one email, and Recepția wrote the parent's
-- address there. The Aparținător now has an email of their own, inside
-- `legal_guardian` (with the name, relation and phone):
--
--   guardian_email  the Aparținător's email, lowercased; how their portal
--                   account finds the child.
--   message_email   where every email about this Pacient goes: the
--                   Aparținător's when there is one, else the Pacient's own.
--                   The senders read this column, never `email` directly.
--
-- The Aparținător's account sees the child at „Persoane în grijă”: on
-- sign-in, tier2.portal_link_guardian() writes a `care` link (linked_via
-- 'guardian') for every Pacient whose guardian_email is the caller's
-- verified email. When the Fișă changes Aparținător (or their email), the
-- trigger below removes those links: the next sign-in of the new one links
-- again, and the old one no longer matches.
--
-- An email of the Aparținător also clears «Fără email» (0117): the messages
-- have somewhere to go.
--
-- Run as `postgres`.

ALTER TABLE tier2.patients
  ADD COLUMN IF NOT EXISTS guardian_email TEXT
    GENERATED ALWAYS AS (lower(NULLIF(btrim(legal_guardian ->> 'email'), ''))) STORED;

ALTER TABLE tier2.patients
  ADD COLUMN IF NOT EXISTS message_email TEXT
    GENERATED ALWAYS AS (
      COALESCE(NULLIF(btrim(legal_guardian ->> 'email'), ''), NULLIF(btrim(email), ''))
    ) STORED;

CREATE INDEX IF NOT EXISTS patients_guardian_email_idx
  ON tier2.patients (guardian_email) WHERE guardian_email IS NOT NULL;

-- 0117's trigger, now also for the Aparținător's email. Generated columns
-- are not computed yet in a BEFORE trigger, hence the JSON read.
CREATE OR REPLACE FUNCTION tier2.patients_clear_no_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NULLIF(btrim(NEW.email), '') IS NOT NULL
     OR NULLIF(btrim(NEW.legal_guardian ->> 'email'), '') IS NOT NULL THEN
    NEW.no_email_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS patients_clear_no_email ON tier2.patients;
CREATE TRIGGER patients_clear_no_email
  BEFORE INSERT OR UPDATE OF email, no_email_reason, legal_guardian ON tier2.patients
  FOR EACH ROW EXECUTE FUNCTION tier2.patients_clear_no_email();

-- A link written for the Aparținător.
ALTER TABLE tier2.patient_account_link DROP CONSTRAINT IF EXISTS patient_account_link_linked_via_check;
ALTER TABLE tier2.patient_account_link ADD CONSTRAINT patient_account_link_linked_via_check
  CHECK (linked_via IN ('bind', 'migration', 'staff', 'answer', 'guardian'));

-- The caller's account becomes „în grija mea” for every Pacient that names
-- its verified email as the Aparținător's. Returns how many links it wrote.
-- A Pacient the account said „nu-l cunosc” about (0130) stays out.
CREATE OR REPLACE FUNCTION tier2.portal_link_guardian()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clerk TEXT := NULLIF(current_setting('app.patient_clerk_id', true), '');
  v_email TEXT := NULLIF(current_setting('app.patient_email', true), '');
  v_count integer;
BEGIN
  IF v_clerk IS NULL OR v_email IS NULL THEN
    RETURN 0;
  END IF;
  INSERT INTO tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via)
  SELECT v_clerk, p.id, 'care', 'guardian'
  FROM tier2.patients p
  WHERE p.guardian_email = v_email
    AND p.clerk_user_id IS DISTINCT FROM v_clerk
    AND NOT EXISTS (SELECT 1 FROM tier2.patient_account_refusal r
                    WHERE r.clerk_user_id = v_clerk AND r.patient_id = p.id)
  ON CONFLICT (clerk_user_id, patient_id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION tier2.portal_link_guardian() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.portal_link_guardian() TO tier2_worker;

-- Another Aparținător, or another email: the old account loses the child.
CREATE OR REPLACE FUNCTION tier2.patients_guardian_unlink()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.guardian_email IS DISTINCT FROM OLD.guardian_email THEN
    DELETE FROM tier2.patient_account_link
    WHERE patient_id = NEW.id AND linked_via = 'guardian';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS patients_guardian_unlink ON tier2.patients;
CREATE TRIGGER patients_guardian_unlink
  AFTER UPDATE OF legal_guardian ON tier2.patients
  FOR EACH ROW EXECUTE FUNCTION tier2.patients_guardian_unlink();
