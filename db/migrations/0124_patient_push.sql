-- 0124: push for the Cont de pacient (ticket #89, spec #66).
--
-- The portal installs on the phone as the «NeuralMed» app and receives push
-- for the Programări, the documents and (#90) the Mesaje of the account's
-- Pacienți. The account is the Clerk user: subscriptions and preferences are
-- keyed on it, like the platform staff's (0045), not on a Pacient.
--
--   patient_push_subscriptions   one row per device the account enrolled;
--   patient_notification_prefs   push (all devices) and recall (the recall
--                                e-mail, #94); both on until the account
--                                turns them off. The Programări and document
--                                e-mails themselves cannot be turned off.
--
-- Who to notify about a Pacient: tier2.patient_account_link is readable only
-- by the account itself (0120), so the system path asks this function. It
-- answers only inside a cabinet's context (app.practice_id) and only for a
-- Pacient of that cabinet: a cabinet learns which accounts follow its own
-- patients, and nothing about anyone else's.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier1.patient_push_subscriptions (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id TEXT        NOT NULL,
  endpoint      TEXT        NOT NULL UNIQUE,
  p256dh        TEXT        NOT NULL,
  auth          TEXT        NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS patient_push_user_idx ON tier1.patient_push_subscriptions (clerk_user_id);

CREATE TABLE IF NOT EXISTS tier1.patient_notification_prefs (
  clerk_user_id TEXT        PRIMARY KEY,
  push          BOOLEAN     NOT NULL DEFAULT true,
  recall        BOOLEAN     NOT NULL DEFAULT true,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON tier1.patient_push_subscriptions TO tier1_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON tier1.patient_notification_prefs TO tier1_worker;

CREATE OR REPLACE FUNCTION tier2.patient_accounts_to_notify(p_patient UUID)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT l.clerk_user_id
  FROM tier2.patient_account_link l
  WHERE l.patient_id = p_patient
    AND NULLIF(current_setting('app.practice_id', true), '') IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM tier2.patients p
        WHERE p.id = p_patient
          AND p.created_by_practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
      ) OR EXISTS (
        SELECT 1 FROM tier2.practice_patient pp
        WHERE pp.patient_id = p_patient
          AND pp.practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
      )
    );
$$;

REVOKE EXECUTE ON FUNCTION tier2.patient_accounts_to_notify(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.patient_accounts_to_notify(UUID) TO tier2_worker;
