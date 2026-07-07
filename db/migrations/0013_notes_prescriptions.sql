-- ---------------------------------------------------------------------------
-- 0013: confirmed clinical notes + prescriptions + amendments (TASK-042)
--
-- The end of the scribe flow: a reviewed draft becomes an IMMUTABLE
-- tier2.notes row (Law 95/2006 record integrity). Confirmation is write-once
-- — there is no UPDATE/DELETE path. A correction is a NEW tier2.note_amendments
-- row that supersedes the note (append-only history), never an in-place edit.
--
-- Prescriptions live in their own table because every medication line is
-- individually confirmed in the UI (FR-012) before the row may be written;
-- the note keeps the same lines for a self-contained clinical document.
--
-- note_drafts gains edit_distance: computed once at confirmation (draft-vs-
-- confirmed, per-field + aggregate) — the FR-014 "% confirmed without major
-- edits" metric, the primary product signal.
--
-- (Migration numbering: the roadmap named this 0008, but 0008 was long taken
-- by the ICD-10 import; this is 0013.)
-- ---------------------------------------------------------------------------

ALTER TABLE tier2.note_drafts ADD COLUMN edit_distance JSONB;

-- Confirmed clinical note — one per visit, immutable after insert.
CREATE TABLE tier2.notes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id      UUID NOT NULL,
  practice_id   UUID NOT NULL,
  physician_id  UUID NOT NULL,
  patient_id    UUID NOT NULL REFERENCES tier2.patients(id),
  template_version_id UUID NOT NULL,
  -- { [fieldKey]: confirmedValue } — confirmed/edited values only.
  fields        JSONB NOT NULL,
  icd10_codes   TEXT[] NOT NULL DEFAULT '{}',   -- from the nomenclature only
  confirmed_by  UUID NOT NULL,
  confirmed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One note per visit.
  UNIQUE (visit_id),
  -- Pin the scoping tuple to the visit (integrity-checked denormalization,
  -- as on recordings/transcripts/note_drafts).
  FOREIGN KEY (visit_id, practice_id, physician_id)
    REFERENCES tier2.visits (id, practice_id, physician_id),
  -- Lets prescriptions FK the full scoping tuple.
  UNIQUE (id, practice_id, physician_id)
);

CREATE INDEX notes_practice_idx ON tier2.notes (practice_id);
CREATE INDEX notes_patient_idx  ON tier2.notes (patient_id);

CREATE TABLE tier2.prescriptions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id       UUID NOT NULL,
  practice_id   UUID NOT NULL,
  physician_id  UUID NOT NULL,
  patient_id    UUID NOT NULL REFERENCES tier2.patients(id),
  -- [{ drug, dose, frequency, duration, confirmedAt }] — each line was
  -- individually confirmed in the review UI before this row could exist.
  lines         JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (note_id, practice_id, physician_id)
    REFERENCES tier2.notes (id, practice_id, physician_id)
);

CREATE INDEX prescriptions_note_idx     ON tier2.prescriptions (note_id);
CREATE INDEX prescriptions_practice_idx ON tier2.prescriptions (practice_id);

-- Amendments: same shape as a note plus supersedes_note_id + reason. Also
-- immutable — a further correction supersedes the amendment in turn, so the
-- chain is a complete append-only history.
CREATE TABLE tier2.note_amendments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id      UUID NOT NULL,
  practice_id   UUID NOT NULL,
  physician_id  UUID NOT NULL,
  patient_id    UUID NOT NULL REFERENCES tier2.patients(id),
  template_version_id UUID NOT NULL,
  fields        JSONB NOT NULL,
  icd10_codes   TEXT[] NOT NULL DEFAULT '{}',
  supersedes_note_id UUID NOT NULL,   -- the note or amendment being corrected
  reason        TEXT NOT NULL,
  confirmed_by  UUID NOT NULL,
  confirmed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (visit_id, practice_id, physician_id)
    REFERENCES tier2.visits (id, practice_id, physician_id)
);

CREATE INDEX note_amendments_visit_idx    ON tier2.note_amendments (visit_id);
CREATE INDEX note_amendments_practice_idx ON tier2.note_amendments (practice_id);

-- Immutability: UPDATE/DELETE on a confirmed record always raises. This is the
-- hard guarantee (the RLS UPDATE/DELETE policies below exist only so the row
-- is REACHED and this trigger fires loudly, instead of a silent 0-row no-op).
CREATE OR REPLACE FUNCTION tier2.forbid_record_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'tier2.% is immutable (Law 95/2006 record integrity); corrections create an amendment row', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER notes_immutable
  BEFORE UPDATE OR DELETE ON tier2.notes
  FOR EACH ROW EXECUTE FUNCTION tier2.forbid_record_mutation();
CREATE TRIGGER prescriptions_immutable
  BEFORE UPDATE OR DELETE ON tier2.prescriptions
  FOR EACH ROW EXECUTE FUNCTION tier2.forbid_record_mutation();
CREATE TRIGGER note_amendments_immutable
  BEFORE UPDATE OR DELETE ON tier2.note_amendments
  FOR EACH ROW EXECUTE FUNCTION tier2.forbid_record_mutation();

-- ---------------------------------------------------------------------------
-- RLS — physician-scoped, FORCE everywhere (0004/0010 pattern). SELECT/INSERT
-- are the real access; UPDATE/DELETE policies exist ONLY so the immutability
-- trigger reaches the owner's own rows and raises (defense in depth — even a
-- future bug that tried to mutate cannot, and non-owners never see the row).
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.notes           ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.notes           FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.prescriptions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.prescriptions   FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.note_amendments ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.note_amendments FORCE  ROW LEVEL SECURITY;

-- notes
CREATE POLICY notes_physician_select ON tier2.notes
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY notes_physician_insert ON tier2.notes
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY notes_physician_mutate ON tier2.notes
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY notes_physician_del ON tier2.notes
  FOR DELETE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

-- prescriptions
CREATE POLICY prescriptions_physician_select ON tier2.prescriptions
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY prescriptions_physician_insert ON tier2.prescriptions
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY prescriptions_physician_mutate ON tier2.prescriptions
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY prescriptions_physician_del ON tier2.prescriptions
  FOR DELETE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

-- note_amendments
CREATE POLICY note_amendments_physician_select ON tier2.note_amendments
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY note_amendments_physician_insert ON tier2.note_amendments
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY note_amendments_physician_mutate ON tier2.note_amendments
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY note_amendments_physician_del ON tier2.note_amendments
  FOR DELETE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
