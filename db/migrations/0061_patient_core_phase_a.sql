-- 0061_patient_core_phase_a.sql
--
-- W3 / spec Phase A: the patient core — identity detail, the practice
-- relationship, insurance, and consent provenance.
-- Spec: docs/patient-record-implementation-en.md §3.2.
--
-- Every column here is ADDITIVE and nullable. Nothing existing is retyped,
-- renamed or dropped: `patients` and `consents` are live tables behind an RLS
-- policy set and a Drizzle schema, and Phase A is meant to enrich them, not
-- reshape them.
--
-- ⚠️ THE CAREFUL PART IS tier2.patient_visible(). It is the single function
-- every tier2 RLS policy calls to answer "may this practice see this patient",
-- and the audit flagged widening it as risk C-4/R3: replacing its branches with
-- a practice_patient membership check would SILENTLY NARROW visibility for
-- patients linked only by a visit or a consent, which is most of them.
--
-- So the existing three branches (registrar / visit / consent) are preserved
-- verbatim and a FOURTH is added. Visibility can only grow, never shrink, and
-- tests/isolation/{tenant,tier2-core}.test.ts must pass UNMODIFIED either side
-- of this migration — that is the acceptance check, not a code review.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- patients — identity detail (§3.2)
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.patients
  ADD COLUMN IF NOT EXISTS cnp_valid        BOOLEAN,
  ADD COLUMN IF NOT EXISTS id_doc_type      TEXT,
  ADD COLUMN IF NOT EXISTS id_doc_number    TEXT,
  ADD COLUMN IF NOT EXISTS sex              TEXT,
  ADD COLUMN IF NOT EXISTS citizenship      TEXT,
  ADD COLUMN IF NOT EXISTS address_line     TEXT,
  ADD COLUMN IF NOT EXISTS address_city     TEXT,
  ADD COLUMN IF NOT EXISTS address_county   TEXT,
  ADD COLUMN IF NOT EXISTS address_postcode TEXT,
  -- §7 rule 15: records for patients under 18 carry a guardian, consent flows
  -- go through them, and the portal grants access to the guardian with a
  -- defined transition at majority. jsonb because the shape (name, relation,
  -- contact, ID) is stable but not queried.
  ADD COLUMN IF NOT EXISTS legal_guardian   JSONB,
  ADD COLUMN IF NOT EXISTS deceased_date    DATE;

ALTER TABLE tier2.patients
  DROP CONSTRAINT IF EXISTS patients_sex_check;
ALTER TABLE tier2.patients
  ADD CONSTRAINT patients_sex_check
  CHECK (sex IS NULL OR sex IN ('M', 'F', 'unspecified'));

ALTER TABLE tier2.patients
  DROP CONSTRAINT IF EXISTS patients_id_doc_type_check;
ALTER TABLE tier2.patients
  ADD CONSTRAINT patients_id_doc_type_check
  CHECK (id_doc_type IS NULL OR id_doc_type IN ('CI', 'passport', 'other'));

-- One patient per valid CNP. Partial, because the CNP is nullable (foreign
-- nationals) and an INVALID one must not claim the slot — a mistyped CNP
-- silently merging two people is the failure this guards.
CREATE UNIQUE INDEX IF NOT EXISTS patients_cnp_unique_idx
  ON tier2.patients (cnp) WHERE cnp IS NOT NULL AND cnp_valid;

-- ---------------------------------------------------------------------------
-- consents — provenance and legal basis (§3.2)
-- ---------------------------------------------------------------------------
-- NOTE: `channel` from the spec is NOT added — the existing `method` column
-- already carries it ('in_office' etc.). Two columns meaning the same thing is
-- how a record becomes ambiguous about which one is authoritative.
ALTER TABLE tier2.consents
  ADD COLUMN IF NOT EXISTS legal_basis      TEXT,
  -- Which consent TEXT the patient actually agreed to. Without it, a later
  -- wording change makes every prior consent unprovable.
  ADD COLUMN IF NOT EXISTS document_version TEXT,
  ADD COLUMN IF NOT EXISTS evidence_path    TEXT,
  ADD COLUMN IF NOT EXISTS collected_by     UUID;

-- ---------------------------------------------------------------------------
-- practice_patient — the explicit relationship (§3.2)
-- ---------------------------------------------------------------------------
-- Added as a MATERIALISATION of a relationship that was previously only
-- implicit (a visit or a consent existed). It carries what those cannot: when
-- the practice first saw this patient, their legacy record number from a
-- migrated system, and the referring GP.
CREATE TABLE IF NOT EXISTS tier2.practice_patient (
  practice_id     UUID NOT NULL,
  patient_id      UUID NOT NULL REFERENCES tier2.patients(id),
  first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at    TIMESTAMPTZ,
  family_doctor   TEXT,
  internal_code   TEXT,                       -- legacy record number, on migration
  status          TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'transferred')),
  PRIMARY KEY (practice_id, patient_id)
);

CREATE INDEX IF NOT EXISTS practice_patient_patient_idx
  ON tier2.practice_patient (patient_id);

-- ---------------------------------------------------------------------------
-- patient_insurance — drives reimbursement and service package (§3.2)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.patient_insurance (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      UUID NOT NULL REFERENCES tier2.patients(id),
  practice_id     UUID NOT NULL,
  insured         BOOLEAN NOT NULL,
  house_code      TEXT,                        -- county health insurance house (CJAS)
  category        TEXT,                        -- 'salariat'|'pensionar'|'copil'|...
  exemption_basis TEXT,
  valid_from      DATE,
  valid_to        DATE,
  -- ⚠️ Point-in-time, and the ONE field in the record that is genuinely
  -- unrecoverable later (state-platform-alignment.md §3.3): a patient's
  -- insurance status a year ago cannot be reconstructed from today's state.
  -- The authoritative answer is the state's — these columns record what WE
  -- were told and when we checked, never a claim of our own.
  verified_at     TIMESTAMPTZ,
  verified_source TEXT,
  recorded_by     UUID,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS patient_insurance_current_idx
  ON tier2.patient_insurance (patient_id, practice_id, valid_from DESC);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.practice_patient   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.practice_patient   FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_insurance  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_insurance  FORCE  ROW LEVEL SECURITY;

CREATE POLICY practice_patient_select ON tier2.practice_patient
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
-- ⚠️ NO patient_visible() guard on this INSERT, unlike every other table here,
-- and the asymmetry is deliberate: this table is one of the things that MAKES
-- a patient visible. Requiring prior visibility would make the relationship
-- unopenable. The guard that matters is the practice_id check — a practice can
-- only ever claim a relationship for ITSELF.
CREATE POLICY practice_patient_insert ON tier2.practice_patient
  FOR INSERT TO tier2_worker
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY practice_patient_update ON tier2.practice_patient
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

CREATE POLICY patient_insurance_select ON tier2.patient_insurance
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY patient_insurance_insert ON tier2.patient_insurance
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY patient_insurance_update ON tier2.patient_insurance
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- ---------------------------------------------------------------------------
-- patient_visible — ADD a branch, change nothing else (audit C-4 / R3)
-- ---------------------------------------------------------------------------
-- The three original branches are reproduced verbatim from 0010:169-192. The
-- fourth admits a patient the practice has an explicit relationship with but
-- has not yet seen — which is precisely the onboarding case Phase I needs, and
-- which the visit/consent branches deliberately do not cover.
--
-- SECURITY DEFINER and `SET search_path = ''` are preserved: the function must
-- read patients.created_by_practice_id WITHOUT recursing into the patients
-- SELECT policy, which calls this function.
CREATE OR REPLACE FUNCTION tier2.patient_visible(p_patient UUID)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM tier2.patients p
    WHERE p.id = p_patient
      AND p.created_by_practice_id =
          NULLIF(current_setting('app.practice_id', true), '')::uuid
  ) OR EXISTS (
    SELECT 1 FROM tier2.visits v
    WHERE v.patient_id = p_patient
      AND v.practice_id =
          NULLIF(current_setting('app.practice_id', true), '')::uuid
  ) OR EXISTS (
    SELECT 1 FROM tier2.consents c
    WHERE c.patient_id = p_patient
      AND c.practice_id =
          NULLIF(current_setting('app.practice_id', true), '')::uuid
  ) OR EXISTS (
    -- Phase A addition: an explicit, active practice–patient relationship.
    SELECT 1 FROM tier2.practice_patient pp
    WHERE pp.patient_id = p_patient
      AND pp.practice_id =
          NULLIF(current_setting('app.practice_id', true), '')::uuid
      AND pp.status = 'active'
  );
$$;

REVOKE EXECUTE ON FUNCTION tier2.patient_visible(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.patient_visible(UUID) TO tier2_worker;
