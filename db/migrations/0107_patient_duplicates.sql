-- 0107: tier2.patient_duplicates — Posibil duplicat (spec #1, D14–D15).
--
-- One row per pair of a cabinet's patients that may be the same person.
-- The system flags a pair when a patient is created (reception AI unsure,
-- the same phone with a similar name, the identical name with the same birth
-- date); a member flags one by hand. A pair rejected («Nu sunt aceeași
-- persoană») stays rejected: the system never proposes it again, because
-- the pair is unique and detection inserts with ON CONFLICT DO NOTHING.
-- «merged» is set by Unirea fișelor (#13).
--
-- Only ids, never identity: the names are read through tier2.patients, under
-- its own RLS. patient_a < patient_b, so a pair has one row whatever the
-- order it was found in.
--
-- Every member of the cabinet sees, flags and rejects pairs (D18, user story
-- 56: reception flags even though it cannot merge). A pair may only name
-- patients the cabinet can see (patient_visible), so nobody can flag a
-- stranger into their cabinet.
--
-- practice_id makes tier1.delete_practice (0104) remove the rows with the
-- cabinet. Run as `postgres`.

CREATE TABLE tier2.patient_duplicates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  patient_a UUID NOT NULL REFERENCES tier2.patients(id),
  patient_b UUID NOT NULL REFERENCES tier2.patients(id),
  -- 'system' (detection) or 'member' (by hand).
  source TEXT NOT NULL CHECK (source IN ('system', 'member')),
  -- Why the system flagged it; null when a member did.
  reason TEXT CHECK (reason IN ('unsure-match', 'same-phone', 'same-name-dob')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'rejected', 'merged')),
  flagged_by UUID,                          -- tier1.members.id; null = the system
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_by UUID,                         -- who rejected (or merged) it
  resolved_at TIMESTAMPTZ,
  CHECK (patient_a < patient_b),
  CHECK ((source = 'member') = (reason IS NULL)),
  UNIQUE (practice_id, patient_a, patient_b)
);

-- The pairs of one patient, from either side; the list's open filter.
CREATE INDEX patient_duplicates_b_idx ON tier2.patient_duplicates (practice_id, patient_b);
CREATE INDEX patient_duplicates_open_idx ON tier2.patient_duplicates (practice_id)
  WHERE status = 'open';

ALTER TABLE tier2.patient_duplicates ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_duplicates FORCE ROW LEVEL SECURITY;

CREATE POLICY patient_duplicates_select ON tier2.patient_duplicates
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

CREATE POLICY patient_duplicates_insert ON tier2.patient_duplicates
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_a)
    AND tier2.patient_visible(patient_b)
  );

CREATE POLICY patient_duplicates_update ON tier2.patient_duplicates
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON tier2.patient_duplicates TO tier2_worker;
