-- 0130: the account answers who the Pacienți on its email are (ticket #83,
-- spec #66).
--
-- An account signs in with a verified email. Every unbound Pacient a cabinet
-- registered on that email is a candidate. When they are all one person, the
-- portal links them by itself (the bind of 0032). When there are several
-- names (a family sharing one address), the portal asks, for each:
--
--   eu           → the Pacient is the account holder: bind it (clerk_user_id);
--   în grija mea → a Persoană în grijă: a `care` link (0120);
--   nu-l cunosc  → not theirs: never asked again, and Recepția gets a task to
--                  correct the email on that Fișă (server code, tier2.tasks).
--
-- The portal session cannot write tier2.patient_account_link (0120) or this
-- table, so the answer goes through one SECURITY DEFINER function. It accepts
-- only a Pacient whose email IS the caller's verified email and that nobody has
-- bound yet: a request cannot claim anyone else.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.patient_account_refusal (
  clerk_user_id TEXT        NOT NULL,
  patient_id    UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  refused_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (clerk_user_id, patient_id)
);

ALTER TABLE tier2.patient_account_refusal ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_account_refusal FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS patient_account_refusal_select_self ON tier2.patient_account_refusal;
CREATE POLICY patient_account_refusal_select_self ON tier2.patient_account_refusal
  FOR SELECT TO tier2_worker
  USING (clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), ''));

GRANT SELECT ON tier2.patient_account_refusal TO tier2_worker;

-- 'self' | 'care' | 'unknown'. True when the answer was recorded; false when
-- the Pacient is not a candidate of this caller (not on their verified email,
-- already bound, or already answered), so nothing changed.
CREATE OR REPLACE FUNCTION tier2.portal_answer_link(p_patient UUID, p_answer TEXT)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clerk TEXT := NULLIF(current_setting('app.patient_clerk_id', true), '');
  v_email TEXT := NULLIF(current_setting('app.patient_email', true), '');
BEGIN
  IF v_clerk IS NULL OR v_email IS NULL OR p_answer NOT IN ('self', 'care', 'unknown') THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM tier2.patients
  WHERE id = p_patient AND clerk_user_id IS NULL AND lower(email) = v_email;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM tier2.patient_account_link WHERE clerk_user_id = v_clerk AND patient_id = p_patient)
     OR EXISTS (SELECT 1 FROM tier2.patient_account_refusal WHERE clerk_user_id = v_clerk AND patient_id = p_patient) THEN
    RETURN false;
  END IF;

  IF p_answer = 'self' THEN
    -- The trigger of 0120 writes the `self` link. One record per cabinet per
    -- account (0046): a second "eu" at the same cabinet is refused.
    BEGIN
      UPDATE tier2.patients SET clerk_user_id = v_clerk WHERE id = p_patient AND clerk_user_id IS NULL;
    EXCEPTION WHEN unique_violation THEN
      RETURN false;
    END;
  ELSIF p_answer = 'care' THEN
    INSERT INTO tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via)
    VALUES (v_clerk, p_patient, 'care', 'answer');
  ELSE
    INSERT INTO tier2.patient_account_refusal (clerk_user_id, patient_id) VALUES (v_clerk, p_patient);
  END IF;
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION tier2.portal_answer_link(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.portal_answer_link(UUID, TEXT) TO tier2_worker;
