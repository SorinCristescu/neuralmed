-- 0105_cnp_unique_per_cabinet.sql
-- A patient belongs to its cabinet (docs/adr/0001-pacientul-apartine-cabinetului.md):
-- the same person at two cabinets is two patients, so a valid CNP is unique
-- WITHIN a cabinet, not across all of them. The global index from 0061 made
-- a second cabinet's insert fail on a row it cannot even see through RLS —
-- an error that told it the CNP existed elsewhere.
--
-- Existing CNPs were never marked valid (the old «Pacient nou» did not set
-- cnp_valid), so they sat outside any unique index. They are checked once
-- here with the app's rule (src/lib/cnp.ts: S 1–9, month and day in range,
-- weighted control digit 279146358279 mod 11, 10 → 1) and marked valid.
--
-- Checked before writing (23 Oct 2026): no CNP repeats, per cabinet or
-- globally, on production (76 patients) or on the demo (150).
--
-- Run as `postgres`.

DROP INDEX IF EXISTS tier2.patients_cnp_unique_idx;

UPDATE tier2.patients p
SET cnp_valid = true
WHERE p.cnp ~ '^[1-9][0-9]{12}$'
  AND p.cnp_valid IS DISTINCT FROM true
  AND substr(p.cnp, 4, 2)::int BETWEEN 1 AND 12
  AND substr(p.cnp, 6, 2)::int BETWEEN 1 AND 31
  AND (
    SELECT CASE WHEN t.s % 11 = 10 THEN 1 ELSE t.s % 11 END
    FROM (
      SELECT sum(substr(p.cnp, i, 1)::int * substr('279146358279', i, 1)::int) AS s
      FROM generate_series(1, 12) AS i
    ) t
  ) = substr(p.cnp, 13, 1)::int;

CREATE UNIQUE INDEX IF NOT EXISTS patients_practice_cnp_unique_idx
  ON tier2.patients (created_by_practice_id, cnp)
  WHERE cnp IS NOT NULL AND cnp_valid;
