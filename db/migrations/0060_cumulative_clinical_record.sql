-- 0060_cumulative_clinical_record.sql
--
-- W3 / spec Phase B: the cumulative clinical record — what the patient carries
-- between visits, as opposed to what happened at one encounter.
-- Spec: docs/patient-record-implementation-en.md §3.3, §4.5, §7 rules 4/7/8.
--
-- THE HEADLINE: `tier2.patient_allergy` closes audit finding X-2. Until now
-- the only allergy capture in the entire system was a free-text textarea in one
-- starter template, landing in an arbitrary jsonb key with no safety marker and
-- read by nothing — while the specification stated three times over that a
-- declared allergy must appear at every prescribing action.
--
-- ⚠️ THE RULE THAT MAKES THIS TABLE DIFFERENT FROM EVERY OTHER CLINICAL TABLE
-- (§4.5, §7 rule 7): an allergy is surfaced at prescribing EVEN WHEN
-- UNCONFIRMED. Everywhere else in this system, `confirmed_at IS NULL` means
-- "invisible to the record". Here it means "visible, and visibly marked as a
-- patient declaration". The confirmation gate governs what becomes RECORD; it
-- must never suppress a SAFETY SIGNAL. Any query that filters this table by
-- `confirmed_at IS NOT NULL` before showing it at prescribing is a defect.
--
-- ── RLS SCOPING: a deliberate deviation from the specification ──────────────
-- The spec's §3.3 tables carry NO practice_id — allergies live on the patient,
-- globally. That is clinically ideal and it is NOT what this migration does.
--
-- These tables are practice-scoped, matching tier2.visits and tier2.consents.
-- Reason: making one practice's clinical records readable by another is a
-- cross-organisation PHI disclosure, and this repository already has a decision
-- document for exactly that question — docs/decisions/patient-portability.md —
-- which is implemented DARK behind PORTABILITY_ENABLED pending counsel review.
-- Quietly establishing a second, unflagged cross-org channel through the
-- allergy table would route around that gate.
--
-- Consequence, stated plainly: an allergy recorded at practice A is not visible
-- at practice B today. Within a practice — which is where prescribing happens —
-- the safety signal works completely. Widening this later is a POLICY change
-- (one RLS predicate), not a schema change: `practice_id` stays as provenance
-- either way. Revisit with the portability counsel review.
--
-- Grants are automatic (ALTER DEFAULT PRIVILEGES, 0001). Run as `postgres`.

-- ---------------------------------------------------------------------------
-- Allergies — ⚠️ SAFETY-CRITICAL
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.patient_allergy (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      UUID NOT NULL REFERENCES tier2.patients(id),
  practice_id     UUID NOT NULL,              -- recording practice; see the RLS note above

  -- IDENTITY is the terminology code (audit R8). `cim_code`/`atc_code` are
  -- BINDINGS snapshotted from the terminology entry at record time, so a later
  -- catalogue revision cannot retroactively change what was recorded.
  -- Nullable: an "other, specify" entry (§4.4) has no code, and is logged to
  -- tier1.terminology_uncoded instead of being auto-mapped to a near match.
  allergen_code   TEXT,
  cim_code        TEXT,
  atc_code        TEXT,
  -- ALWAYS human-readable, even when coded (§3.3). A row whose label can only
  -- be resolved by joining a catalogue is a row that reads as blank the day the
  -- join fails — not acceptable for an allergy.
  allergen_text   TEXT NOT NULL,
  allergen_type   TEXT NOT NULL DEFAULT 'other'
    CHECK (allergen_type IN ('medication', 'substance', 'food', 'environmental', 'other')),

  reaction_code   TEXT,                        -- tier1 `allergy_reaction` terminology
  reaction_text   TEXT,
  -- ⚠️ RECORDED BY THE PHYSICIAN, NEVER COMPUTED (§3.3, §7 rule 11). Nothing in
  -- this system may derive a severity from a reaction description.
  severity        TEXT
    CHECK (severity IS NULL OR severity IN ('mild', 'moderate', 'severe', 'anaphylaxis')),
  onset_date      DATE,
  notes           TEXT,

  status          TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'resolved', 'refuted')),
  -- §7 rule 8: "An allergy row is never silently deactivated; deactivation
  -- requires a reason and a physician." Enforced structurally rather than by
  -- convention — a status change without both is rejected by the database.
  deactivated_by      UUID,
  deactivated_at      TIMESTAMPTZ,
  deactivation_reason TEXT,

  source          TEXT NOT NULL DEFAULT 'physician'
    CHECK (source IN ('physician', 'patient_declared', 'migration', 'external')),
  recorded_by     UUID,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- 🔴 Confirmation makes it RECORD. It does NOT gate visibility at
  -- prescribing — see the header. A NULL here is a patient declaration.
  confirmed_by    UUID,
  confirmed_at    TIMESTAMPTZ,

  CONSTRAINT patient_allergy_deactivation_requires_reason CHECK (
    status = 'active'
    OR (deactivated_by IS NOT NULL AND deactivated_at IS NOT NULL
        AND deactivation_reason IS NOT NULL AND length(btrim(deactivation_reason)) > 0)
  ),
  CONSTRAINT patient_allergy_confirmation_is_paired CHECK (
    (confirmed_by IS NULL) = (confirmed_at IS NULL)
  )
);

-- The prescribing-time lookup. Partial on active: the query that matters is
-- "what must I see before I prescribe for this patient", and it must never be
-- a sequential scan behind a modal.
CREATE INDEX IF NOT EXISTS patient_allergy_active_idx
  ON tier2.patient_allergy (patient_id, practice_id) WHERE status = 'active';
-- Resolve a prescribed medicine up to a declared class: the prescription line
-- carries a CIM code, the medicine carries an ATC code, and a class-level
-- allergy carries the ATC prefix.
CREATE INDEX IF NOT EXISTS patient_allergy_atc_idx
  ON tier2.patient_allergy (atc_code) WHERE atc_code IS NOT NULL AND status = 'active';
-- One live row per allergen per patient per practice; re-declaring updates.
CREATE UNIQUE INDEX IF NOT EXISTS patient_allergy_unique_active_idx
  ON tier2.patient_allergy (patient_id, practice_id, COALESCE(allergen_code, allergen_text))
  WHERE status = 'active';

-- ---------------------------------------------------------------------------
-- History: personal, family, surgical, risk factors, immunisations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.patient_history_item (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      UUID NOT NULL REFERENCES tier2.patients(id),
  practice_id     UUID NOT NULL,
  category        TEXT NOT NULL
    CHECK (category IN ('family', 'personal_pathological', 'personal_physiological',
                        'surgical', 'risk_factor', 'immunisation')),
  item_code       TEXT,                        -- terminology identity
  icd10_code      TEXT,                        -- binding
  description     TEXT NOT NULL,
  onset_date      DATE,
  resolved_date   DATE,
  status          TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'resolved', 'refuted')),
  source          TEXT NOT NULL DEFAULT 'physician'
    CHECK (source IN ('physician', 'scribe', 'patient_declared', 'migration', 'external')),
  -- When an encounter finding is promoted into the cumulative record
  -- (§1 axis 3: "today's history of present illness becomes tomorrow's
  -- personal history"), always through explicit physician confirmation.
  origin_visit_id UUID REFERENCES tier2.visits(id) ON DELETE SET NULL,
  recorded_by     UUID,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Unlike allergies, conditions and procedures DO wait for confirmation
  -- before entering the cumulative history (§4.5, final paragraph).
  confirmed_by    UUID,
  confirmed_at    TIMESTAMPTZ,
  CONSTRAINT patient_history_confirmation_is_paired CHECK (
    (confirmed_by IS NULL) = (confirmed_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS patient_history_active_idx
  ON tier2.patient_history_item (patient_id, practice_id, category) WHERE status = 'active';
-- The physician's start-of-visit "pending declarations" list.
CREATE INDEX IF NOT EXISTS patient_history_pending_idx
  ON tier2.patient_history_item (practice_id, patient_id)
  WHERE confirmed_at IS NULL AND status = 'active';

-- ---------------------------------------------------------------------------
-- Current / chronic medication — binds to the medicines subsystem
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.patient_medication (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      UUID NOT NULL REFERENCES tier2.patients(id),
  practice_id     UUID NOT NULL,
  cim_code        TEXT,                        -- tier1.medicines; NULL when unmatched
  free_text       TEXT,                        -- what was stated, when unmatched
  dci             TEXT,
  dose            TEXT,
  frequency       TEXT,
  route           TEXT,
  started_on      DATE,
  ended_on        DATE,
  prescribed_externally BOOLEAN NOT NULL DEFAULT false,
  status          TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'stopped')),
  source          TEXT NOT NULL DEFAULT 'physician'
    CHECK (source IN ('prescription', 'physician', 'patient_declared', 'migration')),
  recorded_by     UUID,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_by    UUID,
  confirmed_at    TIMESTAMPTZ,
  -- A medication row must say WHAT, one way or the other.
  CONSTRAINT patient_medication_identifiable CHECK (
    cim_code IS NOT NULL OR (free_text IS NOT NULL AND length(btrim(free_text)) > 0)
  ),
  CONSTRAINT patient_medication_confirmation_is_paired CHECK (
    (confirmed_by IS NULL) = (confirmed_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS patient_medication_active_idx
  ON tier2.patient_medication (patient_id, practice_id) WHERE status = 'active';

-- ---------------------------------------------------------------------------
-- Supplements — a SEPARATE entity type (medicines brief §8), never a
-- prescription line. The separation is the safety property: a supplement must
-- be structurally incapable of reaching a prescription field, which a shared
-- table with a `kind` column would not guarantee.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.patient_supplement (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      UUID NOT NULL REFERENCES tier2.patients(id),
  practice_id     UUID NOT NULL,
  supplement_id   UUID,                        -- tier1.supplements, when matched
  free_text       TEXT NOT NULL,
  dose            TEXT,
  started_on      DATE,
  ended_on        DATE,
  status          TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'stopped')),
  source          TEXT NOT NULL DEFAULT 'patient_declared'
    CHECK (source IN ('physician', 'patient_declared', 'migration')),
  recorded_by     UUID,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS patient_supplement_active_idx
  ON tier2.patient_supplement (patient_id, practice_id) WHERE status = 'active';

-- ---------------------------------------------------------------------------
-- RLS — ENABLE + FORCE, per-command policies, fail-closed context.
-- Pattern and rationale: 0010_tier2_core.sql:215-362. Per-command rather than
-- FOR ALL because referential cascades bypass RLS.
--
-- The anti-claim guard on INSERT (tier2.patient_visible) is what stops a
-- guessed patient UUID from being used to manufacture visibility.
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.patient_allergy      ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_allergy      FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_history_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_history_item FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_medication   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_medication   FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_supplement   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_supplement   FORCE  ROW LEVEL SECURITY;

CREATE POLICY patient_allergy_select ON tier2.patient_allergy
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY patient_allergy_insert ON tier2.patient_allergy
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY patient_allergy_update ON tier2.patient_allergy
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
-- No DELETE policy: an allergy is never removed, only resolved/refuted with a
-- reason and a physician (§7 rule 8). Default-denied by the absence of a policy.

CREATE POLICY patient_history_select ON tier2.patient_history_item
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY patient_history_insert ON tier2.patient_history_item
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY patient_history_update ON tier2.patient_history_item
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

CREATE POLICY patient_medication_select ON tier2.patient_medication
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY patient_medication_insert ON tier2.patient_medication
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY patient_medication_update ON tier2.patient_medication
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

CREATE POLICY patient_supplement_select ON tier2.patient_supplement
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
CREATE POLICY patient_supplement_insert ON tier2.patient_supplement
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
CREATE POLICY patient_supplement_update ON tier2.patient_supplement
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
