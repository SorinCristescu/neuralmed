-- 0120: one Cont de pacient, several Pacienți (ticket #82, spec #66 / ADR-0002).
--
-- Until now an account reached its patients through tier2.patients.clerk_user_id:
-- one row per cabinet, all of them the account holder. A parent could not see a
-- child, because the child's record is not "them". This table is the account's
-- list of Pacienți, each with how the account holder relates to them:
--
--   self — the Pacient is the account holder (eu);
--   care — a Persoană în grijă: a child or another person the holder looks after.
--
-- Every portal read and write already goes through tier2.portal_patient_ids()
-- (0046) and tier2.portal_patient_at_practice() (0073). Re-pointing the first at
-- this table puts the Persoane în grijă under the same policies, with nothing
-- else to change: an account sees exactly the Pacienți linked to it, never one
-- more.
--
-- patients.clerk_user_id stays: the first sign-in bind, the CNP-verified link
-- (portability) and the record merge still write it. A trigger mirrors it into
-- this table as a `self` link, so those paths keep working unchanged and the
-- table is the one place the portal reads.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.patient_account_link (
  clerk_user_id TEXT        NOT NULL,
  patient_id    UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  relation      TEXT        NOT NULL CHECK (relation IN ('self', 'care')),
  -- How the link was made: the first sign-in or the CNP flow (bind), this
  -- migration's backfill, a cabinet (staff), or the account's own answer to
  -- "eu / în grija mea / nu-l cunosc" (answer, ticket #83).
  linked_via    TEXT        NOT NULL DEFAULT 'bind'
    CHECK (linked_via IN ('bind', 'migration', 'staff', 'answer')),
  linked_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (clerk_user_id, patient_id)
);

CREATE INDEX IF NOT EXISTS patient_account_link_patient_idx
  ON tier2.patient_account_link (patient_id);

ALTER TABLE tier2.patient_account_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_account_link FORCE ROW LEVEL SECURITY;

-- The account reads its own links, nothing else. No portal INSERT, UPDATE or
-- DELETE: links are written by the trigger below and by server code under the
-- system context (#83, #84), never by a request the patient shapes.
DROP POLICY IF EXISTS patient_account_link_select_self ON tier2.patient_account_link;
CREATE POLICY patient_account_link_select_self ON tier2.patient_account_link
  FOR SELECT TO tier2_worker
  USING (clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), ''));

GRANT SELECT ON tier2.patient_account_link TO tier2_worker;

-- ---------------------------------------------------------------------------
-- Backfill: every account bound today is the holder of that record.
-- ---------------------------------------------------------------------------
INSERT INTO tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via)
SELECT clerk_user_id, id, 'self', 'migration'
FROM tier2.patients
WHERE clerk_user_id IS NOT NULL
ON CONFLICT (clerk_user_id, patient_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Keep it in step with patients.clerk_user_id
-- ---------------------------------------------------------------------------
-- A bind (null → account) adds the `self` link; an unbind or a merge that
-- moves the account away (account → null or another) removes the old one.
-- SECURITY DEFINER: the portal session that binds cannot write this table.
CREATE OR REPLACE FUNCTION tier2.sync_patient_account_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.clerk_user_id IS NOT NULL
     AND OLD.clerk_user_id IS DISTINCT FROM NEW.clerk_user_id THEN
    DELETE FROM tier2.patient_account_link
    WHERE clerk_user_id = OLD.clerk_user_id AND patient_id = OLD.id AND relation = 'self';
  END IF;
  IF NEW.clerk_user_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.clerk_user_id IS DISTINCT FROM NEW.clerk_user_id) THEN
    INSERT INTO tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via)
    VALUES (NEW.clerk_user_id, NEW.id, 'self', 'bind')
    ON CONFLICT (clerk_user_id, patient_id) DO UPDATE SET relation = 'self';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS patients_sync_account_link ON tier2.patients;
CREATE TRIGGER patients_sync_account_link
  AFTER INSERT OR UPDATE OF clerk_user_id ON tier2.patients
  FOR EACH ROW EXECUTE FUNCTION tier2.sync_patient_account_link();

-- ---------------------------------------------------------------------------
-- The account's Pacienți: now every linked one, the holder and those in care
-- ---------------------------------------------------------------------------
-- Same signature as 0046, so every policy built on it (0046, 0064, 0069,
-- 0070, 0073, 0078) widens to the Persoane în grijă and to nothing else.
CREATE OR REPLACE FUNCTION tier2.portal_patient_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT patient_id FROM tier2.patient_account_link
  WHERE clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), '')
$$;

-- The patients row itself: the account reads every Pacient linked to it, and
-- (as in 0032) the row it holds. The second branch is not redundant: a bind
-- (UPDATE … SET clerk_user_id) must see its new row at once, before the AFTER
-- trigger has written the link.
DROP POLICY IF EXISTS patients_select_self ON tier2.patients;
CREATE POLICY patients_select_self ON tier2.patients
  FOR SELECT TO tier2_worker
  USING (
    (clerk_user_id IS NOT NULL
      AND clerk_user_id = NULLIF(current_setting('app.patient_clerk_id', true), ''))
    OR id IN (SELECT tier2.portal_patient_ids())
  );
