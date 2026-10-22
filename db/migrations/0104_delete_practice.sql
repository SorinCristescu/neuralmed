-- 0104_delete_practice.sql
-- Platformă → Clienți → cabinet → «Șterge cabinetul»
-- (docs/plans/stergere-cabinet.md). Deletes EVERY row a cabinet owns, in one
-- transaction, including its signed clinical record (the user's explicit
-- decision, variant A, 2026-10-22): the dialog shows how many notes and
-- prescriptions go with it.
--
-- Why a database function: tier2 tables carry practice_id WITHOUT a foreign
-- key to tier1.practices (the tiers are separate on purpose), so deleting the
-- practice row reaches none of them. The function walks the catalog instead:
-- every table in tier1/tier2 with a practice_id column, children before
-- parents, computed from the foreign keys at run time — a table added later is
-- covered without touching this file. audit.* is never touched: the access log
-- is the legal evidence of who saw what, and holds no clinical content.
--
-- Patients: deleted only when this cabinet alone holds them (created here, not
-- linked to another cabinet, referenced by no other cabinet's row). A shared
-- patient keeps their identity; only this cabinet's rows about them go.
--
-- Signed records (notes, amendments, prescriptions, signatures) are immutable
-- by trigger (Law 95/2006). tier2.forbid_record_mutation now lets ONE kind of
-- delete through: inside tier1.delete_practice (owner role `postgres`), for
-- the cabinet being deleted, flagged by a transaction-local setting. Every
-- other update or delete is refused exactly as before.
--
-- Callable only by `postgres` (the platform's admin connection); the app's
-- roles get no EXECUTE. Run as `postgres`.

CREATE OR REPLACE FUNCTION tier2.forbid_record_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_user = 'postgres'
     AND current_setting('neuralmed.purge_practice', true) = OLD.practice_id::text THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'tier2.% is immutable (Law 95/2006 record integrity); corrections create an amendment row', TG_TABLE_NAME;
END;
$$;

-- Every table (tier1/tier2) a cabinet's rows live in, by practice_id.
CREATE OR REPLACE FUNCTION tier1.practice_scoped_tables()
RETURNS SETOF regclass
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $$
  SELECT c.oid::regclass
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'practice_id' AND NOT a.attisdropped
   WHERE n.nspname IN ('tier1', 'tier2')
     AND c.relkind IN ('r', 'p')
     AND NOT c.relispartition
$$;

-- Patients this cabinet alone holds: created here, linked to no other
-- cabinet, and referenced by no other cabinet's row anywhere.
CREATE OR REPLACE FUNCTION tier1.practice_own_patients(p_id uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  own uuid[];
  r record;
BEGIN
  SELECT coalesce(array_agg(pt.id), '{}') INTO own
    FROM tier2.patients pt
   WHERE pt.created_by_practice_id = p_id
     AND NOT EXISTS (
       SELECT 1 FROM tier2.practice_patient pp
        WHERE pp.patient_id = pt.id AND pp.practice_id <> p_id);
  -- Drop any patient another cabinet's row still points at.
  FOR r IN
    SELECT c.conrelid::regclass AS child, ca.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
     WHERE c.contype = 'f'
       AND c.confrelid = 'tier2.patients'::regclass
       AND c.conrelid IN (SELECT * FROM tier1.practice_scoped_tables())
  LOOP
    EXECUTE format(
      'SELECT coalesce(array_agg(x), ''{}'') FROM (SELECT unnest($1) AS x EXCEPT SELECT %I FROM %s WHERE practice_id <> $2) s',
      r.col, r.child)
      INTO own USING own, p_id;
  END LOOP;
  RETURN QUERY SELECT unnest(own);
END;
$$;

-- What deleting the cabinet would remove: rows per table, plus the patients
-- only this cabinet holds. Read-only; the dialog shows it.
CREATE OR REPLACE FUNCTION tier1.practice_footprint(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  t regclass;
  n bigint;
  report jsonb := '{}'::jsonb;
BEGIN
  FOR t IN SELECT * FROM tier1.practice_scoped_tables() LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE practice_id = $1', t) INTO n USING p_id;
    IF n > 0 THEN report := report || jsonb_build_object(t::text, n); END IF;
  END LOOP;
  SELECT count(*) INTO n FROM tier1.practice_own_patients(p_id);
  IF n > 0 THEN report := report || jsonb_build_object('tier2.patients', n); END IF;
  RETURN report;
END;
$$;

-- The delete itself. Returns rows removed per table. All or nothing.
CREATE OR REPLACE FUNCTION tier1.delete_practice(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  scoped text[];
  remaining text[];
  t text;
  n bigint;
  progress boolean;
  doomed uuid[];
  report jsonb := '{}'::jsonb;
  r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tier1.practices WHERE id = p_id) THEN
    RAISE EXCEPTION 'delete_practice: practice % not found', p_id;
  END IF;

  -- Decide the patients BEFORE this cabinet's links to them are gone.
  SELECT coalesce(array_agg(x), '{}') INTO doomed FROM tier1.practice_own_patients(p_id) x;

  -- Lets the immutability trigger pass, for this cabinet, in this transaction.
  PERFORM set_config('neuralmed.purge_practice', p_id::text, true);

  SELECT array_agg(t0::text) INTO scoped FROM tier1.practice_scoped_tables() t0;
  remaining := scoped;

  -- Children before parents: a table goes once no remaining table points at it.
  LOOP
    EXIT WHEN remaining IS NULL OR cardinality(remaining) = 0;
    progress := false;
    FOREACH t IN ARRAY remaining LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint c
         WHERE c.contype = 'f'
           AND c.confrelid = t::regclass
           AND c.conrelid <> c.confrelid
           AND c.conrelid::regclass::text = ANY (remaining)
      ) THEN
        -- Rows in tables WITHOUT practice_id that block this delete (no
        -- cascade) hang off this cabinet's rows: remove them first.
        FOR r IN
          SELECT c.conrelid::regclass::text AS child, ca.attname AS ccol, pa.attname AS pcol
            FROM pg_constraint c
            JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
            JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
           WHERE c.contype = 'f'
             AND c.confrelid = t::regclass
             AND c.conrelid <> c.confrelid
             AND c.confdeltype IN ('a', 'r')
             AND NOT (c.conrelid::regclass::text = ANY (scoped))
        LOOP
          EXECUTE format('DELETE FROM %s WHERE %I IN (SELECT %I FROM %s WHERE practice_id = $1)',
                         r.child, r.ccol, r.pcol, t) USING p_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          IF n > 0 THEN
            report := report || jsonb_build_object(r.child, coalesce((report->>r.child)::bigint, 0) + n);
          END IF;
        END LOOP;

        EXECUTE format('DELETE FROM %s WHERE practice_id = $1', t) USING p_id;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n > 0 THEN report := report || jsonb_build_object(t, n); END IF;
        remaining := array_remove(remaining, t);
        progress := true;
      END IF;
    END LOOP;
    IF NOT progress THEN
      RAISE EXCEPTION 'delete_practice: foreign-key cycle among %', remaining;
    END IF;
  END LOOP;

  -- The patients only this cabinet held, and what still points at them from
  -- tables without practice_id (record grants, …).
  IF cardinality(doomed) > 0 THEN
    FOR r IN
      SELECT c.conrelid::regclass::text AS child, ca.attname AS col
        FROM pg_constraint c
        JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
       WHERE c.contype = 'f'
         AND c.confrelid = 'tier2.patients'::regclass
         AND c.conrelid <> c.confrelid
         AND NOT (c.conrelid::regclass::text = ANY (scoped))
    LOOP
      EXECUTE format('DELETE FROM %s WHERE %I = ANY ($1)', r.child, r.col) USING doomed;
    END LOOP;
    DELETE FROM tier2.patients WHERE id = ANY (doomed);
    GET DIAGNOSTICS n = ROW_COUNT;
    report := report || jsonb_build_object('tier2.patients', n);
  END IF;

  DELETE FROM tier1.practices WHERE id = p_id;
  report := report || jsonb_build_object('tier1.practices', 1);
  RETURN report;
END;
$$;

REVOKE ALL ON FUNCTION tier1.practice_scoped_tables() FROM PUBLIC;
REVOKE ALL ON FUNCTION tier1.practice_own_patients(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION tier1.practice_footprint(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION tier1.delete_practice(uuid) FROM PUBLIC;
