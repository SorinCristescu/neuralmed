-- 0008_icd10.sql
-- ICD-10 RO nomenclature (TASK-028): the safety rail behind safetyType
-- 'icd10' fields — the UI autocompletes ONLY from this table and the AI is
-- never allowed to emit codes directly. Populated by
-- scripts/import-icd10.mjs (CSV: code;label_ro — see db/README.md for the
-- official sources); ships with a cardiology-focused starter subset.
-- Run as `postgres`.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE tier1.icd10_codes (
  code VARCHAR(10) PRIMARY KEY,       -- e.g. 'I10', 'E11.9'
  label_ro TEXT NOT NULL
);

-- Trigram search on the Romanian label (NFR: < 150 ms) + prefix search on
-- the code itself.
CREATE INDEX icd10_codes_label_trgm_idx
  ON tier1.icd10_codes USING GIN (label_ro gin_trgm_ops);
CREATE INDEX icd10_codes_code_idx
  ON tier1.icd10_codes (code varchar_pattern_ops);
