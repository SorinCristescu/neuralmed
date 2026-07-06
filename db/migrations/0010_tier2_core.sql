-- 0010_tier2_core.sql
-- Tier2 core tables (TASK-031, PRD § Data Model — tier2): patients,
-- consents, visits, recordings, transcripts. Every table: RLS ENABLED and
-- FORCED, policies keyed on the app.practice_id / app.member_id /
-- app.member_role session variables set per transaction by the session
-- context helper (TASK-009). Pattern reference: 0004_rls_canary.sql.
-- Run as `postgres`.

-- Shared updated_at trigger for tier2 (mirrors tier1.set_updated_at).
CREATE OR REPLACE FUNCTION tier2.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- patients — practice-INDEPENDENT (process-flows §2): no practice_id column.
-- The practice relationship is derived: a practice session may see a patient
-- only if a visit or a consent links them (tier2.patient_visible below).
-- ---------------------------------------------------------------------------
CREATE TABLE tier2.patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(255) NOT NULL,
  phone VARCHAR(32),                          -- E.164; lookup key for WhatsApp/voice
  phone_hash TEXT GENERATED ALWAYS AS (encode(sha256(phone::bytea), 'hex')) STORED,
  email VARCHAR(255),
  cnp CHAR(13),                               -- checksum-validated at the app boundary; nullable until CNAS needs it
  date_of_birth DATE,
  clerk_user_id TEXT UNIQUE,                  -- set when the patient activates portal access
  -- Registering practice (addition over the PRD DDL): part of the
  -- visibility rule AND the anti-claim guard — without it, any practice
  -- could "claim" a foreign patient by inserting a consent/visit row with a
  -- guessed patient UUID. Immutable after insert (trigger below).
  created_by_practice_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Phone lookup happens on the hash (booking flows resolve patients by
-- phone without scanning plaintext numbers).
CREATE INDEX patients_phone_hash_idx ON tier2.patients (phone_hash);

-- ---------------------------------------------------------------------------
-- consents — per patient AND practice (FR-007: three kinds)
-- ---------------------------------------------------------------------------
CREATE TABLE tier2.consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  practice_id UUID NOT NULL,                  -- consent is per practice
  kind VARCHAR(30) NOT NULL
    CHECK (kind IN ('gdpr_contact','gdpr_health_data','audio_recording')),
  granted_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  method VARCHAR(20) NOT NULL CHECK (method IN ('portal','in_office','whatsapp')),
  form_template_version_id UUID,              -- which consent text they agreed to
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX consents_patient_practice_idx
  ON tier2.consents (patient_id, practice_id, kind);

-- ---------------------------------------------------------------------------
-- visits — operational spine of the scribe; visible practice-wide (an
-- assistant sees visit EXISTENCE; clinical content hangs off recordings/
-- transcripts/drafts/notes which are physician-scoped)
-- ---------------------------------------------------------------------------
CREATE TABLE tier2.visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  physician_id UUID NOT NULL,                 -- tier1.members.id; clinical scoping key
  patient_id UUID NOT NULL REFERENCES tier2.patients(id),
  appointment_id UUID,                        -- tier1 ref, nullable for walk-ins
  note_template_version_id UUID NOT NULL,     -- schema version extraction runs against
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress','ended','processing','draft_ready','confirmed','manual')),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Composite uniqueness so clinical children can FK the FULL scoping tuple:
-- a recording/transcript can never claim a different practice or physician
-- than its visit (the denormalization below is integrity-checked, not
-- convention-checked).
ALTER TABLE tier2.visits
  ADD CONSTRAINT visits_id_scope_unique UNIQUE (id, practice_id, physician_id);

CREATE INDEX visits_practice_status_idx ON tier2.visits (practice_id, status);
CREATE INDEX visits_physician_idx ON tier2.visits (practice_id, physician_id);
CREATE INDEX visits_patient_idx ON tier2.visits (patient_id);

-- ---------------------------------------------------------------------------
-- recordings / transcripts — CLINICAL content. practice_id + physician_id
-- are denormalized onto every clinical row (technical-architecture §:
-- per-doctor isolation is a DB-layer property, not a join-time one) so RLS
-- needs no subquery and FR-032 holds row-by-row.
-- ---------------------------------------------------------------------------
CREATE TABLE tier2.recordings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id UUID NOT NULL,
  practice_id UUID NOT NULL,
  physician_id UUID NOT NULL,
  storage_path TEXT NOT NULL,                 -- private bucket; chunked uploads assembled
  duration_sec INT,
  status VARCHAR(20) NOT NULL DEFAULT 'uploading'
    CHECK (status IN ('uploading','uploaded','transcribing','transcribed','failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (visit_id, practice_id, physician_id)
    REFERENCES tier2.visits (id, practice_id, physician_id) ON DELETE CASCADE
);

CREATE INDEX recordings_visit_idx ON tier2.recordings (visit_id);

CREATE TABLE tier2.transcripts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id UUID NOT NULL,
  practice_id UUID NOT NULL,
  physician_id UUID NOT NULL,
  raw_text TEXT NOT NULL,
  redacted_text TEXT,                         -- the ONLY text that may reach Claude
  redaction_map JSONB,                        -- [{placeholder, original, kind}] — never leaves tier2
  stt_meta JSONB,                             -- confidence, words, model version
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (visit_id, practice_id, physician_id)
    REFERENCES tier2.visits (id, practice_id, physician_id) ON DELETE CASCADE
);

CREATE INDEX transcripts_visit_idx ON tier2.transcripts (visit_id);

-- updated_at triggers, uniformly.
CREATE TRIGGER patients_set_updated_at
  BEFORE UPDATE ON tier2.patients
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();
CREATE TRIGGER consents_set_updated_at
  BEFORE UPDATE ON tier2.consents
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();
CREATE TRIGGER visits_set_updated_at
  BEFORE UPDATE ON tier2.visits
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();
CREATE TRIGGER recordings_set_updated_at
  BEFORE UPDATE ON tier2.recordings
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();
CREATE TRIGGER transcripts_set_updated_at
  BEFORE UPDATE ON tier2.transcripts
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

-- ---------------------------------------------------------------------------
-- Patient visibility helper — "registered-here OR linked-by-visit-or-consent".
--
-- SECURITY DEFINER (owner: postgres, which has BYPASSRLS on hosted Supabase
-- and is superuser on the CI shadow DB) with EXPLICIT practice scoping
-- inside — it must read patients.created_by_practice_id without recursing
-- into the patients SELECT policy (which calls this function). Empty
-- context: NULLIF yields NULL, every comparison is NULL, everything is
-- denied. EXECUTE is revoked from PUBLIC; only tier2_worker may call it.
--
-- Phase 3 adds the tier1.appointments linkage here (PRD: "visit/appointment
-- links them") — a booked-but-never-seen patient is NOT yet visible; until
-- then reception creates patients at booking time via created_by.
-- ---------------------------------------------------------------------------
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
  );
$$;

REVOKE EXECUTE ON FUNCTION tier2.patient_visible(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tier2.patient_visible(UUID) TO tier2_worker;

-- created_by_practice_id is immutable — an UPDATE may never re-home a
-- patient to another practice (or orphan them from their registrar).
CREATE OR REPLACE FUNCTION tier2.forbid_patient_rehoming()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.created_by_practice_id IS DISTINCT FROM OLD.created_by_practice_id THEN
    RAISE EXCEPTION 'patients.created_by_practice_id is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER patients_created_by_immutable
  BEFORE UPDATE ON tier2.patients
  FOR EACH ROW EXECUTE FUNCTION tier2.forbid_patient_rehoming();

-- ---------------------------------------------------------------------------
-- RLS — ENABLE + FORCE everywhere; policies per 0004 canary pattern.
-- NULLIF guards the missing-context empty string: no context, no rows.
-- Policies are PER COMMAND everywhere: a command with no permissive policy
-- (e.g. DELETE on visits) is default-denied — FOR ALL policies proved too
-- blunt (a practice-scoped FOR ALL on visits would let ANY member delete a
-- visit and cascade-destroy another physician's recordings/transcripts,
-- because referential-integrity cascades bypass RLS).
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.patients    ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patients    FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.consents    ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.consents    FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.visits      ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.visits      FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.recordings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.recordings  FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.transcripts FORCE  ROW LEVEL SECURITY;

-- Shorthand used below (inlined — policies cannot reference each other):
--   my_practice = NULLIF(current_setting('app.practice_id', true), '')::uuid
--   my_member   = NULLIF(current_setting('app.member_id',   true), '')::uuid
--   my_role     = NULLIF(current_setting('app.member_role', true), '')

-- patients: visible/updatable only through patient_visible (registrar,
-- visit, or consent); INSERT must stamp the caller's own practice as
-- registrar. No DELETE policy — medical-record subjects are never
-- hard-deleted by the app (GDPR erasure is a manual, audited, break-glass
-- procedure). INSERT ... RETURNING works because the registrar clause of
-- patient_visible admits the fresh row.
CREATE POLICY patients_select_visible ON tier2.patients
  FOR SELECT TO tier2_worker
  USING (tier2.patient_visible(id));
CREATE POLICY patients_insert_as_registrar ON tier2.patients
  FOR INSERT TO tier2_worker
  WITH CHECK (
    created_by_practice_id =
      NULLIF(current_setting('app.practice_id', true), '')::uuid
  );
CREATE POLICY patients_update_visible ON tier2.patients
  FOR UPDATE TO tier2_worker
  USING (tier2.patient_visible(id))
  WITH CHECK (tier2.patient_visible(id));

-- consents: practice-scoped; INSERT additionally requires the patient to
-- already be visible to this practice (anti-claim guard — without it a
-- guessed patient UUID + consent INSERT would grant full visibility).
-- No DELETE — consent history is legal evidence; revocation is an UPDATE
-- (revoked_at).
CREATE POLICY consents_select_practice ON tier2.consents
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );
CREATE POLICY consents_insert_practice ON tier2.consents
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY consents_update_practice ON tier2.consents
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

-- visits: existence is practice-visible by design (assistants see the
-- schedule); INSERT requires a visible patient (anti-claim); UPDATE is the
-- treating physician's alone (status transitions are scribe operations,
-- and repointing physician_id/patient_id must not be a practice-wide
-- power). No DELETE — a visit with clinical children is never hard-deleted
-- (mistakes are status changes), which also kills the cascade side channel.
CREATE POLICY visits_select_practice ON tier2.visits
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );
CREATE POLICY visits_insert_practice ON tier2.visits
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY visits_update_own_physician ON tier2.visits
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

-- recordings: clinical content — every command is restricted to the
-- treating physician's context (practice check is implied by the composite
-- FK to visits plus the physician clause, but stated explicitly anyway).
-- DELETE stays available to the owner: audio has a retention lifecycle
-- (delete-after-transcription policies run under the physician's context).
CREATE POLICY recordings_physician_all ON tier2.recordings
  FOR ALL TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

-- transcripts: clinical record — physician-scoped SELECT/INSERT/UPDATE,
-- NO DELETE policy (record integrity; erasure is break-glass).
CREATE POLICY transcripts_physician_select ON tier2.transcripts
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY transcripts_physician_insert ON tier2.transcripts
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY transcripts_physician_update ON tier2.transcripts
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
