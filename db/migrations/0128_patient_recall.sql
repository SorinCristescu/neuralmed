-- 0128: the recall by e-mail (ticket #94, spec #66).
--
-- A Pacient who has not come back for the cabinet's recall window gets the
-- e-mail «E timpul pentru control», only with an active contact consent
-- (gdpr_contact) and only until they unsubscribe. This table holds, per
-- cabinet and Pacient, the two facts the weekly run needs:
--
--   emailed_at     the last recall e-mail; one per period of inactivity, so a
--                  Pacient who does not come back is not written to every week;
--   opted_out_at   the Pacient unsubscribed from this cabinet's recall, from
--                  the link in the e-mail (the signed token of /dezabonare).
--
-- No clinical data: who to remind and whether they said no. Readable and
-- writable inside the cabinet's own context only (members and the system
-- context alike: the weekly run and the unsubscribe link have no member).
-- An opt-out is never deleted.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.patient_recall (
  practice_id  UUID        NOT NULL,
  patient_id   UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  emailed_at   TIMESTAMPTZ,
  opted_out_at TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (practice_id, patient_id)
);

ALTER TABLE tier2.patient_recall ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_recall FORCE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.patient_recall FROM tier2_worker;
GRANT SELECT, INSERT, UPDATE ON tier2.patient_recall TO tier2_worker;

DROP POLICY IF EXISTS patient_recall_practice ON tier2.patient_recall;
CREATE POLICY patient_recall_practice ON tier2.patient_recall
  FOR ALL TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- An unsubscribe stays: once opted_out_at is set, no update clears it.
CREATE OR REPLACE FUNCTION tier2.patient_recall_keep_opt_out()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.opted_out_at IS NOT NULL AND NEW.opted_out_at IS NULL THEN
    NEW.opted_out_at := OLD.opted_out_at;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS patient_recall_keep_opt_out ON tier2.patient_recall;
CREATE TRIGGER patient_recall_keep_opt_out
  BEFORE UPDATE ON tier2.patient_recall
  FOR EACH ROW EXECUTE FUNCTION tier2.patient_recall_keep_opt_out();
