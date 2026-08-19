-- 0062_encounter_field_rows.sql
--
-- W4 / spec Phase C: the encounter at FIELD level.
-- Spec: docs/patient-record-implementation-en.md §3.4 (:324-368).
--
-- ⚠️ THIS MIGRATION IS PURELY ADDITIVE. It creates the row model beside the
-- existing jsonb one and drops NOTHING. That ordering is the plan's rule
-- (implementation-plan.md §3): no storage change lands before the invariant
-- guarding it has a passing test against the new shape. The sequence is
--   0062  add the tables            ← here
--   W4-b  prove the invariants on rows
--   W4-c  switch review.ts/confirm.ts over
--   W4-d  drop note_drafts.fields / notes.fields / notes.icd10_codes
-- With an empty database an incomplete migration will not announce itself, so
-- the test suite is the only thing standing between these steps.
--
-- ── DELIBERATE DEVIATION: the spec's table would LOSE capability ────────────
-- §3.4's visit_note_field carries `ai_suggested`, `ai_value`, `edited` and
-- `confirmed` — a boolean model. The shipped review surface has a richer one
-- that the spec predates, and building §3.4 verbatim would silently drop:
--   * `status` — pending | confirmed | edited | REJECTED. A boolean `confirmed`
--     cannot express "the physician looked at this and threw it away", which is
--     a different clinical statement from "not yet reviewed".
--   * `confidence` — the AI's own score, which drives the low-confidence
--     marker at 0.6 (FieldReview.tsx:245).
--   * `evidence` — the verbatim transcript span the value came from. This is
--     the grounding that lets a physician check a value against what was said.
--   * `line_statuses` — per-medication-line review state, which is what makes
--     FR-012's per-line confirmation possible at all.
-- So this table is §3.4 PLUS those four. "Add, never weaken" (§5.3) applied to
-- our own migration, not just to practice forks.
--
-- ── A CONCURRENCY CHANGE WORTH KNOWING ABOUT ───────────────────────────────
-- Today every review write takes the single note_drafts row lock, and
-- review.ts:96-108 depends on it: "that single lock serializes it against
-- confirmNote". Per-field rows remove that incidental serialization — two
-- devices editing DIFFERENT fields will no longer contend, which is better,
-- but "last-write-wins across devices" stops being free. confirmNote must
-- therefore keep locking deterministically (it locks the visit row) rather
-- than relying on the draft row it will no longer read. Carried into W4-c.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- visit_note_field — one row per field of the pinned template
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.visit_note_field (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id      UUID NOT NULL REFERENCES tier2.visits(id) ON DELETE CASCADE,
  -- Denormalised scoping tuple, matching recordings/transcripts (0010): it
  -- lets RLS scope without a join back to visits, and the FK keeps it honest.
  practice_id   UUID NOT NULL,
  physician_id  UUID NOT NULL,

  field_key     TEXT NOT NULL,               -- from the PINNED template schema
  field_type    TEXT NOT NULL,
  safety_type   TEXT,                        -- icd10 | medication | allergy | …

  -- Typed columns for the simple types — the point of normalising is that a
  -- vitals trend or a numeric series becomes a query rather than a jsonb walk.
  value_text    TEXT,
  value_num     NUMERIC,
  value_date    DATE,
  -- Composite values (MedicationLine[], Icd10Selection[], string[]) and the
  -- null sentinel. A field uses exactly one of these five.
  value_json    JSONB,

  -- Review state (see the deviation note above).
  status        TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'edited', 'rejected')),
  ai_suggested  BOOLEAN NOT NULL DEFAULT false,
  -- The AI's ORIGINAL value, frozen exactly once on first edit — the FR-014
  -- edit-distance metric is computed from it at confirmation.
  ai_value      JSONB,
  confidence    NUMERIC(4, 3),
  -- Verbatim transcript span. The grounding that lets a physician check a
  -- value against what was actually said, rather than trusting it.
  evidence      TEXT,
  -- Per-line review state for medication fields, same order as value_json.
  -- FR-012's per-line confirmation is impossible without it.
  line_statuses JSONB,

  confirmed_by  UUID,
  confirmed_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (visit_id, field_key),
  CONSTRAINT visit_note_field_confirmation_is_paired CHECK (
    (confirmed_by IS NULL) = (confirmed_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS visit_note_field_visit_idx
  ON tier2.visit_note_field (visit_id);
-- "What is still unreviewed" — the query the review gate runs on every render.
CREATE INDEX IF NOT EXISTS visit_note_field_pending_idx
  ON tier2.visit_note_field (visit_id) WHERE status = 'pending';

-- ---------------------------------------------------------------------------
-- visit_vitals — a dedicated table so values TREND across visits (§3.4)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.visit_vitals (
  visit_id       UUID PRIMARY KEY REFERENCES tier2.visits(id) ON DELETE CASCADE,
  practice_id    UUID NOT NULL,
  patient_id     UUID NOT NULL REFERENCES tier2.patients(id),
  systolic_mmhg  INTEGER,
  diastolic_mmhg INTEGER,
  heart_rate_bpm INTEGER,
  resp_rate      INTEGER,
  temperature_c  NUMERIC(4, 1),
  spo2_percent   INTEGER,
  weight_kg      NUMERIC(5, 2),
  height_cm      NUMERIC(5, 1),
  -- ⚠️ A DETERMINISTIC FORMULA ONLY (§7 rule 11). BMI is arithmetic and is
  -- fine; an "obese"/"underweight" CLASSIFICATION is clinical interpretation
  -- and must never be stored or computed here. There is deliberately no
  -- bmi_category column — its absence is the enforcement.
  bmi            NUMERIC(5, 2),
  glycemia_mgdl  NUMERIC(6, 1),
  measured_at    TIMESTAMPTZ,
  recorded_by    UUID,
  confirmed_by   UUID,
  confirmed_at   TIMESTAMPTZ
);

-- The trend query: this patient's vitals over time, across visits.
CREATE INDEX IF NOT EXISTS visit_vitals_patient_idx
  ON tier2.visit_vitals (patient_id, measured_at DESC);

-- ---------------------------------------------------------------------------
-- visit_diagnosis — ICD-10, autocomplete ONLY (§3.4, §7 rule 3)
-- ---------------------------------------------------------------------------
-- Replaces notes.icd10_codes text[]. The array could not carry rank or
-- certainty, so "principal vs secondary" and "suspected vs confirmed" — both
-- of which change what a referral or a report means — had nowhere to live.
CREATE TABLE IF NOT EXISTS tier2.visit_diagnosis (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id      UUID NOT NULL REFERENCES tier2.visits(id) ON DELETE CASCADE,
  practice_id   UUID NOT NULL,
  -- ⚠️ NEVER free text. Re-validated against tier1.icd10_codes on every write,
  -- exactly as review.ts:545-556 does today — the AI proposes search terms, a
  -- human picks a row, the server checks the row exists.
  icd10_code    TEXT NOT NULL,
  -- Snapshotted label: a diagnosis must stay readable even if the
  -- nomenclature is later revised or the code retired.
  icd10_label   TEXT NOT NULL,
  rank          TEXT NOT NULL DEFAULT 'secondary'
    CHECK (rank IN ('principal', 'secondary')),
  certainty     TEXT
    CHECK (certainty IS NULL OR certainty IN ('suspected', 'confirmed')),
  confirmed_by  UUID,
  confirmed_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (visit_id, icd10_code)
);

CREATE INDEX IF NOT EXISTS visit_diagnosis_visit_idx
  ON tier2.visit_diagnosis (visit_id);
-- Reporting and recall both ask "which patients carry this code".
CREATE INDEX IF NOT EXISTS visit_diagnosis_code_idx
  ON tier2.visit_diagnosis (practice_id, icd10_code);

-- Exactly one principal diagnosis per visit. A note with two principals is
-- not a richer record, it is an ambiguous one — and CNAS reporting has to pick.
CREATE UNIQUE INDEX IF NOT EXISTS visit_diagnosis_one_principal_idx
  ON tier2.visit_diagnosis (visit_id) WHERE rank = 'principal';

-- ---------------------------------------------------------------------------
-- RLS — pattern per 0010:215-362. Per-command, fail-closed, no DELETE policy
-- on clinical content.
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.visit_note_field ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.visit_note_field FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.visit_vitals     ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.visit_vitals     FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.visit_diagnosis  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.visit_diagnosis  FORCE  ROW LEVEL SECURITY;

-- Note-field rows are scoped to the PHYSICIAN as well as the practice, matching
-- tier2.visits: a draft under review belongs to the physician conducting the
-- visit, not to the practice at large (reports-and-notifications-en.md §1).
CREATE POLICY visit_note_field_select ON tier2.visit_note_field
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY visit_note_field_insert ON tier2.visit_note_field
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY visit_note_field_update ON tier2.visit_note_field
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

CREATE POLICY visit_vitals_select ON tier2.visit_vitals
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY visit_vitals_insert ON tier2.visit_vitals
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY visit_vitals_update ON tier2.visit_vitals
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

CREATE POLICY visit_diagnosis_select ON tier2.visit_diagnosis
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY visit_diagnosis_insert ON tier2.visit_diagnosis
  FOR INSERT TO tier2_worker
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY visit_diagnosis_update ON tier2.visit_diagnosis
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- ---------------------------------------------------------------------------
-- visit — Phase C column additions (§3.4)
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.visits
  ADD COLUMN IF NOT EXISTS specialty_code           TEXT,
  ADD COLUMN IF NOT EXISTS setting                  TEXT NOT NULL DEFAULT 'office',
  ADD COLUMN IF NOT EXISTS reason_text              TEXT,
  ADD COLUMN IF NOT EXISTS reason_category          TEXT,
  ADD COLUMN IF NOT EXISTS recording_consent_shown  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS confirmed_by             UUID,
  ADD COLUMN IF NOT EXISTS confirmed_at             TIMESTAMPTZ;

ALTER TABLE tier2.visits DROP CONSTRAINT IF EXISTS visits_setting_check;
ALTER TABLE tier2.visits
  ADD CONSTRAINT visits_setting_check
  CHECK (setting IN ('office', 'telemedicine', 'home'));
