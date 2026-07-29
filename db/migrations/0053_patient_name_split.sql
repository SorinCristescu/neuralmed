-- 0053: split tier2.patients.full_name into first_name + family_name.
--
-- Romanian medical records name people as "Prenume Nume" (given name first),
-- and the staff-facing form now collects the two parts separately. full_name
-- STAYS as the canonical display/sort/search column — ~50 read sites and the
-- (full_name, id) keyset cursor depend on it — but it is no longer written by
-- hand once the parts are known: the trigger below derives it, so the two
-- representations cannot drift.
--
-- The parts are NULLABLE on purpose. The reception agent (WhatsApp/voice)
-- creates bare patient stubs from a spoken name that is often a single token
-- ("Ion"), with no family name to record; NOT NULL here would fail those
-- bookings outright. Completeness is enforced where a human is typing —
-- createPatient's Zod schema (features/patients/server/actions.ts) requires
-- all six fields.
-- Run as `postgres`.

ALTER TABLE tier2.patients
  ADD COLUMN first_name  VARCHAR(120),
  ADD COLUMN family_name VARCHAR(120);

-- Backfill: first whitespace-delimited token is the given name, the remainder
-- (which may itself be multi-word, e.g. "Popescu Ionescu") the family name.
-- A single-token full_name leaves family_name NULL rather than inventing one.
UPDATE tier2.patients
SET first_name  = split_part(btrim(full_name), ' ', 1),
    family_name = NULLIF(
      btrim(substr(btrim(full_name), COALESCE(NULLIF(strpos(btrim(full_name), ' '), 0), length(btrim(full_name))) + 1)),
      ''
    );

-- full_name is derived whenever either part is supplied. Writers that still
-- set full_name alone (reception stubs, isolation tests) are untouched: with
-- both parts NULL the trigger is a no-op.
CREATE OR REPLACE FUNCTION tier2.patients_sync_full_name()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.first_name IS NOT NULL OR NEW.family_name IS NOT NULL THEN
    NEW.full_name := btrim(concat_ws(' ', NEW.first_name, NEW.family_name));
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER patients_sync_full_name
  BEFORE INSERT OR UPDATE OF first_name, family_name ON tier2.patients
  FOR EACH ROW EXECUTE FUNCTION tier2.patients_sync_full_name();
