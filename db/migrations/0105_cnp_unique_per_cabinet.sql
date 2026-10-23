-- 0105_cnp_unique_per_cabinet.sql
-- A patient belongs to its cabinet (docs/adr/0001-pacientul-apartine-cabinetului.md):
-- the same person at two cabinets is two patients, so a valid CNP is unique
-- WITHIN a cabinet, not across all of them. The global index from 0061 made
-- a second cabinet's insert fail on a row it cannot even see through RLS —
-- an error that told it the CNP existed elsewhere.
--
-- Checked before writing (23 Oct 2026): no CNP repeats, per cabinet or
-- globally, on production (76 patients) or on the demo (150).
--
-- Run as `postgres`.

DROP INDEX IF EXISTS tier2.patients_cnp_unique_idx;

CREATE UNIQUE INDEX IF NOT EXISTS patients_practice_cnp_unique_idx
  ON tier2.patients (created_by_practice_id, cnp)
  WHERE cnp IS NOT NULL AND cnp_valid;
