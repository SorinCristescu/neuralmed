-- 0109: Unirea fișelor (spec #1, D16; ticket #13).
--
-- Personalul clinic joins two Pacienți of one cabinet who turned out to be the
-- same person: the Fișa principală stays, the other one's rows move onto it,
-- and the other one is deleted. Irreversible, so it is one transaction, with a
-- row in tier2.patient_merges written in the same transaction.
--
-- Why a database function: the rows that name a patient live in both tiers
-- (31 tier2 tables by foreign key, tier1 by the opaque patient_ref), and
-- several are immutable by trigger (Law 95/2006). The tables are found in the
-- catalog at run time, as in tier1.delete_practice (0104): a table added later
-- moves without touching this file.
--
-- Who may call it: the app's tier2 role, inside a member's session. The
-- function reads that session (app.practice_id, app.member_role) and refuses
-- anyone but a physician or an assistant, and any patient another cabinet
-- created (ADR 0001). Two different valid CNPs, or two different portal
-- accounts, are two people: refused.
--
-- Immutable records (notes, amendments, prescriptions, lines, signatures, CNAS
-- submissions): their guards now let exactly one kind of update through —
-- inside this function (owner `postgres`), the patient changing from the
-- absorbed to the kept one, every other column equal. Every other update or
-- delete is refused as before.
--
-- Unique keys two records can collide on are settled before the move:
--   - an active consent of a kind both have: the absorbed one is closed;
--   - an active allergy to the same allergen: the absorbed one is resolved,
--     with the reason;
--   - the cabinet link (practice_patient): one row, the earlier first-seen,
--     the kept family doctor unless empty;
--   - record grants: of two grants to the same cabinet, the active one stays;
--   - Posibil duplicat pairs: the pair of the two records goes with the
--     absorbed one (the merge log keeps both records; 0107's «merged» status
--     stays unused, as the pair cannot outlive its patient). A pair the
--     absorbed record had with a third patient follows to the kept one, and a
--     rejection («Nu sunt aceeași persoană») carries over to it;
--   - tier1.user_accounts: one account stays, the kept record's; the
--     absorbed one's portal identity, contact consent and cabinet links move
--     onto it.
--
-- Run as `postgres`.

CREATE TABLE tier2.patient_merges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  kept_patient_id UUID NOT NULL,          -- no FK: the log outlives later merges
  absorbed_patient_id UUID NOT NULL,      -- deleted by the merge
  kept_before JSONB NOT NULL,             -- the Fișa principală before
  absorbed JSONB NOT NULL,                -- the absorbed record, whole
  identity_after JSONB NOT NULL,          -- the values the person chose
  moved JSONB NOT NULL,                   -- table → rows moved
  merged_by UUID,                         -- tier1.members.id
  merged_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX patient_merges_practice_idx ON tier2.patient_merges (practice_id, merged_at DESC);

ALTER TABLE tier2.patient_merges ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_merges FORCE ROW LEVEL SECURITY;

-- Read by the cabinet (the log of who joined what, when); written only by
-- tier2.merge_patients.
CREATE POLICY patient_merges_select ON tier2.patient_merges
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

GRANT SELECT ON tier2.patient_merges TO tier2_worker;

-- The one update an immutable record allows: being moved, unchanged, from the
-- absorbed patient to the kept one, inside tier2.merge_patients.
CREATE OR REPLACE FUNCTION tier2.is_patient_merge_move(old_row jsonb, new_row jsonb)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $$
  SELECT current_user = 'postgres'
     AND old_row ->> 'patient_id' IS NOT NULL
     AND old_row ->> 'patient_id' = current_setting('neuralmed.merge_from', true)
     AND new_row ->> 'patient_id' = current_setting('neuralmed.merge_into', true)
     AND (old_row - 'patient_id') = (new_row - 'patient_id');
$$;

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
  IF TG_OP = 'UPDATE' AND tier2.is_patient_merge_move(to_jsonb(OLD), to_jsonb(NEW)) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'tier2.% is immutable (Law 95/2006 record integrity); corrections create an amendment row', TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION tier2.cnas_submission_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF tier2.is_patient_merge_move(to_jsonb(OLD), to_jsonb(NEW)) THEN
    RETURN NEW;
  END IF;
  IF NEW.request_envelope IS DISTINCT FROM OLD.request_envelope
     OR NEW.service_url IS DISTINCT FROM OLD.service_url
     OR NEW.ocsp_url IS DISTINCT FROM OLD.ocsp_url
     OR NEW.cnas_username IS DISTINCT FROM OLD.cnas_username
     OR NEW.operation IS DISTINCT FROM OLD.operation
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.physician_id IS DISTINCT FROM OLD.physician_id
     OR NEW.device_id IS DISTINCT FROM OLD.device_id
     OR NEW.credential_id IS DISTINCT FROM OLD.credential_id
     OR NEW.practice_id IS DISTINCT FROM OLD.practice_id THEN
    RAISE EXCEPTION 'cnas_submission % request is immutable', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('answered','failed','expired') THEN
    RAISE EXCEPTION 'cnas_submission % is already %', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'fetched' AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'cnas_submission % cannot go back to pending', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- p_identity: the Fișa principală's identity after the merge, as the person
-- chose it (the app validates the values): first_name, family_name, cnp,
-- cnp_valid, date_of_birth, sex, phone, email, citizenship, id_doc_type,
-- id_doc_number, address_line, address_city, address_county, family_doctor.
-- Refusals raise P0001 with a message starting «merge:» the app turns into
-- words.
CREATE OR REPLACE FUNCTION tier2.merge_patients(p_keep uuid, p_absorb uuid, p_identity jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_practice uuid := NULLIF(current_setting('app.practice_id', true), '')::uuid;
  v_role text := NULLIF(current_setting('app.member_role', true), '');
  v_member uuid := NULLIF(current_setting('app.member_id', true), '')::uuid;
  k tier2.patients%ROWTYPE;
  a tier2.patients%ROWTYPE;
  r record;
  n bigint;
  moved jsonb := '{}'::jsonb;
  v_merge uuid;
  v_kept_account uuid;
  v_absorbed_account uuid;
  v_clerk text;
  v_consent boolean;
BEGIN
  IF v_practice IS NULL OR v_role IS NULL OR v_role NOT IN ('physician', 'assistant') THEN
    RAISE EXCEPTION 'merge:role';
  END IF;
  IF p_keep = p_absorb THEN
    RAISE EXCEPTION 'merge:same';
  END IF;

  -- Both rows locked, in a fixed order: two merges never deadlock.
  PERFORM 1 FROM tier2.patients WHERE id IN (p_keep, p_absorb) ORDER BY id FOR UPDATE;
  SELECT * INTO k FROM tier2.patients WHERE id = p_keep;
  SELECT * INTO a FROM tier2.patients WHERE id = p_absorb;
  IF k.id IS NULL OR a.id IS NULL THEN
    RAISE EXCEPTION 'merge:gone';
  END IF;
  IF k.created_by_practice_id IS DISTINCT FROM v_practice OR a.created_by_practice_id IS DISTINCT FROM v_practice THEN
    RAISE EXCEPTION 'merge:cabinet';
  END IF;
  IF coalesce(k.cnp_valid, false) AND coalesce(a.cnp_valid, false) AND k.cnp <> a.cnp THEN
    RAISE EXCEPTION 'merge:cnp';
  END IF;
  IF k.clerk_user_id IS NOT NULL AND a.clerk_user_id IS NOT NULL AND k.clerk_user_id <> a.clerk_user_id THEN
    RAISE EXCEPTION 'merge:portal';
  END IF;

  PERFORM set_config('neuralmed.merge_from', p_absorb::text, true);
  PERFORM set_config('neuralmed.merge_into', p_keep::text, true);

  -- The identity. The absorbed record lets go of its unique values first
  -- (CNP per cabinet, portal account per cabinet), then the kept one takes
  -- what the person chose.
  UPDATE tier2.patients SET cnp = NULL, cnp_valid = NULL, clerk_user_id = NULL WHERE id = p_absorb;
  UPDATE tier2.patients SET
    first_name     = p_identity ->> 'first_name',
    family_name    = p_identity ->> 'family_name',
    cnp            = p_identity ->> 'cnp',
    cnp_valid      = CASE WHEN p_identity ->> 'cnp' IS NULL THEN NULL
                          ELSE coalesce((p_identity ->> 'cnp_valid')::boolean, false) END,
    date_of_birth  = (p_identity ->> 'date_of_birth')::date,
    sex            = p_identity ->> 'sex',
    phone          = p_identity ->> 'phone',
    email          = p_identity ->> 'email',
    citizenship    = p_identity ->> 'citizenship',
    id_doc_type    = p_identity ->> 'id_doc_type',
    id_doc_number  = p_identity ->> 'id_doc_number',
    address_line   = p_identity ->> 'address_line',
    address_city   = p_identity ->> 'address_city',
    address_county = p_identity ->> 'address_county',
    legal_guardian = coalesce(k.legal_guardian, a.legal_guardian),
    clerk_user_id  = coalesce(k.clerk_user_id, a.clerk_user_id)
  WHERE id = p_keep;

  -- The cabinet link: one row.
  INSERT INTO tier2.practice_patient AS pp
    (practice_id, patient_id, first_seen_at, last_seen_at, family_doctor, internal_code, status)
  SELECT practice_id, p_keep, first_seen_at, last_seen_at, family_doctor, internal_code, status
    FROM tier2.practice_patient WHERE patient_id = p_absorb
  ON CONFLICT (practice_id, patient_id) DO UPDATE SET
    first_seen_at = LEAST(pp.first_seen_at, EXCLUDED.first_seen_at),
    last_seen_at  = GREATEST(pp.last_seen_at, EXCLUDED.last_seen_at),
    family_doctor = coalesce(pp.family_doctor, EXCLUDED.family_doctor),
    internal_code = coalesce(pp.internal_code, EXCLUDED.internal_code);
  DELETE FROM tier2.practice_patient WHERE patient_id = p_absorb;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN moved := moved || jsonb_build_object('tier2.practice_patient', n); END IF;
  IF p_identity ? 'family_doctor' THEN
    INSERT INTO tier2.practice_patient (practice_id, patient_id, family_doctor)
    VALUES (v_practice, p_keep, p_identity ->> 'family_doctor')
    ON CONFLICT (practice_id, patient_id) DO UPDATE SET family_doctor = EXCLUDED.family_doctor;
  END IF;

  -- Unique keys the two records could share, settled before the move.
  UPDATE tier2.consents c SET revoked_at = now()
   WHERE c.patient_id = p_absorb AND c.revoked_at IS NULL
     AND EXISTS (SELECT 1 FROM tier2.consents o
                  WHERE o.patient_id = p_keep AND o.practice_id = c.practice_id
                    AND o.kind = c.kind AND o.revoked_at IS NULL);
  UPDATE tier2.patient_allergy x
     SET status = 'resolved', deactivated_by = v_member, deactivated_at = now(),
         deactivation_reason = 'Unirea fișelor: aceeași alergie este pe Fișa principală.'
   WHERE x.patient_id = p_absorb AND x.status = 'active'
     AND EXISTS (SELECT 1 FROM tier2.patient_allergy o
                  WHERE o.patient_id = p_keep AND o.practice_id = x.practice_id AND o.status = 'active'
                    AND coalesce(o.allergen_code, o.allergen_text) = coalesce(x.allergen_code, x.allergen_text));
  -- Of two grants to the same cabinet, the active one stays.
  DELETE FROM tier2.record_grants g
   WHERE g.patient_id = p_keep AND g.revoked_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM tier2.record_grants o
                  WHERE o.patient_id = p_absorb AND o.grantor_practice_id = g.grantor_practice_id
                    AND o.grantee_practice_id = g.grantee_practice_id AND o.revoked_at IS NULL);
  DELETE FROM tier2.record_grants g
   WHERE g.patient_id = p_absorb
     AND EXISTS (SELECT 1 FROM tier2.record_grants o
                  WHERE o.patient_id = p_keep AND o.grantor_practice_id = g.grantor_practice_id
                    AND o.grantee_practice_id = g.grantee_practice_id);
  -- Posibil duplicat: the pair of these two goes (the log keeps it); a pair
  -- with a third patient follows to the kept one unless it already exists.
  DELETE FROM tier2.patient_duplicates
   WHERE (patient_a = p_keep AND patient_b = p_absorb) OR (patient_a = p_absorb AND patient_b = p_keep);
  -- «Nu sunt aceeași persoană» said of the absorbed record and a third
  -- patient now holds for the kept one too.
  UPDATE tier2.patient_duplicates kd
     SET status = 'rejected', resolved_by = d.resolved_by, resolved_at = d.resolved_at
    FROM tier2.patient_duplicates d
   WHERE d.status = 'rejected' AND (d.patient_a = p_absorb OR d.patient_b = p_absorb)
     AND kd.practice_id = d.practice_id AND kd.status = 'open'
     AND kd.patient_a = LEAST(p_keep, CASE WHEN d.patient_a = p_absorb THEN d.patient_b ELSE d.patient_a END)
     AND kd.patient_b = GREATEST(p_keep, CASE WHEN d.patient_a = p_absorb THEN d.patient_b ELSE d.patient_a END);
  DELETE FROM tier2.patient_duplicates d
   WHERE (d.patient_a = p_absorb OR d.patient_b = p_absorb)
     AND EXISTS (SELECT 1 FROM tier2.patient_duplicates o
                  WHERE o.practice_id = d.practice_id
                    AND o.patient_a = LEAST(p_keep, CASE WHEN d.patient_a = p_absorb THEN d.patient_b ELSE d.patient_a END)
                    AND o.patient_b = GREATEST(p_keep, CASE WHEN d.patient_a = p_absorb THEN d.patient_b ELSE d.patient_a END));
  UPDATE tier2.patient_duplicates d SET
    patient_a = LEAST(p_keep, CASE WHEN d.patient_a = p_absorb THEN d.patient_b ELSE d.patient_a END),
    patient_b = GREATEST(p_keep, CASE WHEN d.patient_a = p_absorb THEN d.patient_b ELSE d.patient_a END)
   WHERE d.patient_a = p_absorb OR d.patient_b = p_absorb;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN moved := moved || jsonb_build_object('tier2.patient_duplicates', n); END IF;

  -- Every other tier2 row that names the patient, found in the catalog.
  FOR r IN
    SELECT c.conrelid::regclass::text AS child, att.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute att ON att.attrelid = c.conrelid AND att.attnum = c.conkey[1]
     WHERE c.contype = 'f'
       AND c.confrelid = 'tier2.patients'::regclass
       AND c.conrelid <> c.confrelid
       AND c.conrelid NOT IN ('tier2.practice_patient'::regclass, 'tier2.patient_duplicates'::regclass)
     ORDER BY 1, 2
  LOOP
    EXECUTE format('UPDATE %s SET %I = $1 WHERE %I = $2', r.child, r.col, r.col) USING p_keep, p_absorb;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN moved := moved || jsonb_build_object(r.child, n); END IF;
  END LOOP;

  -- tier1 names the patient by the opaque patient_ref. One account stays: the
  -- absorbed one's portal identity, contact consent and cabinet links move
  -- onto the kept one's before it goes.
  SELECT id INTO v_kept_account FROM tier1.user_accounts WHERE patient_ref = p_keep;
  SELECT id, clerk_user_id, contact_consent INTO v_absorbed_account, v_clerk, v_consent
    FROM tier1.user_accounts WHERE patient_ref = p_absorb;
  IF v_kept_account IS NOT NULL AND v_absorbed_account IS NOT NULL THEN
    DELETE FROM tier1.user_account_links l
     WHERE l.account_id = v_absorbed_account
       AND EXISTS (SELECT 1 FROM tier1.user_account_links o
                    WHERE o.account_id = v_kept_account AND o.practice_id = l.practice_id);
    UPDATE tier1.user_account_links SET account_id = v_kept_account WHERE account_id = v_absorbed_account;
    UPDATE tier1.user_accounts SET clerk_user_id = NULL WHERE id = v_absorbed_account;
    UPDATE tier1.user_accounts
       SET clerk_user_id = coalesce(clerk_user_id, v_clerk),
           contact_consent = contact_consent OR coalesce(v_consent, false)
     WHERE id = v_kept_account;
    DELETE FROM tier1.user_accounts WHERE id = v_absorbed_account;
    moved := moved || jsonb_build_object('tier1.user_accounts', 1);
  END IF;
  -- A cabinet linked to both records keeps the link to the kept one.
  DELETE FROM tier1.user_account_links l
   WHERE l.patient_ref = p_absorb
     AND EXISTS (SELECT 1 FROM tier1.user_account_links o
                  WHERE o.practice_id = l.practice_id AND o.patient_ref = p_keep);
  FOR r IN
    SELECT format('%I.%I', col.table_schema, col.table_name) AS tbl
      FROM information_schema.columns col
      JOIN information_schema.tables t
        ON t.table_schema = col.table_schema AND t.table_name = col.table_name AND t.table_type = 'BASE TABLE'
     WHERE col.table_schema = 'tier1' AND col.column_name = 'patient_ref'
     ORDER BY 1
  LOOP
    EXECUTE format('UPDATE %s SET patient_ref = $1 WHERE patient_ref = $2', r.tbl) USING p_keep, p_absorb;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN moved := moved || jsonb_build_object(r.tbl, n); END IF;
  END LOOP;

  INSERT INTO tier2.patient_merges
    (practice_id, kept_patient_id, absorbed_patient_id, kept_before, absorbed, identity_after, moved, merged_by)
  VALUES (v_practice, p_keep, p_absorb, to_jsonb(k), to_jsonb(a), p_identity, moved, v_member)
  RETURNING id INTO v_merge;

  DELETE FROM tier2.patients WHERE id = p_absorb;

  RETURN jsonb_build_object('mergeId', v_merge, 'moved', moved);
END;
$$;

REVOKE ALL ON FUNCTION tier2.merge_patients(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.merge_patients(uuid, uuid, jsonb) TO tier2_worker;
REVOKE ALL ON FUNCTION tier2.is_patient_merge_move(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.is_patient_merge_move(jsonb, jsonb) TO tier2_worker;
