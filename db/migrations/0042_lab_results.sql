-- W2 (platform M2 remainder → practice feature): lab RESULTS, tier 2 (PHI).
-- Hard rules from docs/brief-lab-catalogue.md:
--   · the reference range lives ON THE RESULT, exactly as issued by the
--     performing lab — NEVER on the tier1 catalogue;
--   · no computed abnormal flags anywhere (no boolean, no derived column);
--   · every value is physician-confirmed before it is part of the record
--     (draft → confirmed, the 🔴 per-value gate).
-- lab_test_ref is an opaque pointer to tier1.lab_tests (no cross-schema FK,
-- the appointments.patient_ref pattern); NULL = a test not in the catalogue
-- (free-text name in test_name). Ingestion v1 is manual entry; source is
-- recorded for the day an upload/HL7 path exists.
CREATE TABLE tier2.lab_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  patient_id UUID NOT NULL REFERENCES tier2.patients(id),
  physician_id UUID NOT NULL,               -- recording/confirming physician
  lab_test_ref UUID,                        -- tier1.lab_tests.id (opaque)
  test_name VARCHAR(255) NOT NULL,          -- denormalized display name
  performed_by_lab VARCHAR(160) NOT NULL,   -- the ISSUING lab (Synevo, ...)
  collected_at DATE NOT NULL,
  value_text VARCHAR(255) NOT NULL,         -- as issued; never parsed/judged
  unit VARCHAR(60),
  reference_range VARCHAR(160),             -- AS ISSUED by that lab
  note TEXT,
  source VARCHAR(20) NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual')),
  status VARCHAR(10) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'confirmed')),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX lab_results_patient_idx
  ON tier2.lab_results (patient_id, collected_at DESC);
CREATE INDEX lab_results_practice_idx
  ON tier2.lab_results (practice_id, physician_id);

CREATE TRIGGER lab_results_set_updated_at
  BEFORE UPDATE ON tier2.lab_results
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.lab_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.lab_results FORCE ROW LEVEL SECURITY;

-- Treating-physician scoping, the notes model: results are clinical record.
CREATE POLICY lab_results_select_own ON tier2.lab_results
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

CREATE POLICY lab_results_insert_own ON tier2.lab_results
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

CREATE POLICY lab_results_update_own ON tier2.lab_results
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

GRANT SELECT, INSERT, UPDATE ON tier2.lab_results TO tier2_worker;
