-- 0023_formulary.sql
-- Per-practice formulary + specialty ranking HEURISTIC (brief §7). Neither is
-- a clinical assertion: specialty hints are labelled suggestions (§2.10) and
-- NEVER filter search (§2.8) — they only reorder. Search always returns the
-- full nomenclator. The formulary is the practice's own shortlist, seeded not
-- dictated, that self-improves from real prescribing (use_count).
-- Run as `postgres`.

-- Specialty ranking hint — SUGGESTION ONLY, never a filter (§7.3-7.4).
-- Seeded from ATC level 1/2. Many-to-many by design.
CREATE TABLE tier1.medicine_specialty_hint (
  cim_code      TEXT NOT NULL REFERENCES tier1.medicines(cim_code),
  specialty     TEXT NOT NULL,          -- 'cardiologie' | 'nefrologie' | ...
  weight        NUMERIC(4,3) NOT NULL DEFAULT 0.5,  -- ranking weight, not truth
  derived_from  TEXT NOT NULL,          -- 'atc_heuristic' | 'usage' | 'manual'
  PRIMARY KEY (cim_code, specialty)
);
CREATE INDEX medicine_specialty_hint_specialty_idx
  ON tier1.medicine_specialty_hint (specialty);

-- Per-practice formulary. physician_id NULL = practice-wide; set = personal.
-- §3's PRIMARY KEY (practice_id, cim_code, physician_id) can't hold NULL in a
-- PK, so we use a surrogate id + two partial unique indexes that give the
-- same "one row per (practice, cim, scope)" guarantee.
CREATE TABLE tier1.practice_formulary (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id   UUID NOT NULL,          -- Clerk org id (tier1.practices.id)
  cim_code      TEXT NOT NULL REFERENCES tier1.medicines(cim_code),
  physician_id  UUID,                   -- NULL = practice-wide; set = personal list
  pinned        BOOLEAN NOT NULL DEFAULT false,   -- explicit curation
  use_count     INT NOT NULL DEFAULT 0,           -- learned from prescribing
  last_used_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX practice_formulary_practice_wide_idx
  ON tier1.practice_formulary (practice_id, cim_code)
  WHERE physician_id IS NULL;
CREATE UNIQUE INDEX practice_formulary_personal_idx
  ON tier1.practice_formulary (practice_id, cim_code, physician_id)
  WHERE physician_id IS NOT NULL;
CREATE INDEX practice_formulary_rank_idx
  ON tier1.practice_formulary (practice_id, physician_id, use_count DESC);
