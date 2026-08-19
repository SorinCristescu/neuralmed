-- 0064_prescription_lines.sql
--
-- W5 / spec Phase D: prescriptions and investigations at LINE level.
-- Spec: docs/patient-record-implementation-en.md §3.4 (:370-416), Phase D
-- gate (:1141-1142).
--
-- ⚠️ THIS MIGRATION IS PURELY ADDITIVE. It creates the row model beside the
-- existing `tier2.prescriptions.lines` jsonb and drops nothing. Same ordering
-- rule as W4 (implementation-plan.md §3): no storage change lands before the
-- invariant guarding it has a passing test against the new shape.
--   0064  add the tables                       ← here
--   W5-b  prove the invariants on rows
--   W5-c  switch confirm.ts and every reader over
--   W5-d  drop tier2.prescriptions.lines
--
-- ── THE ONE THING THIS MIGRATION EXISTS TO GET RIGHT ───────────────────────
-- The Phase D gate is "per-line confirmation enforced, bulk confirm
-- structurally impossible". The spec's own column list is:
--
--     confirmed boolean NOT NULL DEFAULT false   -- 🔴 PER LINE. No bulk confirm.
--
-- Taken literally that is a WEAKER guarantee than the jsonb model it replaces,
-- and the implementation plan says so outright (implementation-plan.md:181):
-- a `confirmed` column defaulting to false implies lines are drafted in this
-- table and flipped true later, which makes
--
--     UPDATE tier2.prescription_line SET confirmed = true WHERE prescription_id = $1
--
-- a one-line accident. The jsonb model has no such statement available.
--
-- So this table is built the other way round. Per-line REVIEW already happens
-- upstream, in tier2.visit_note_field.line_statuses (0062) — that is where a
-- line moves pending → confirmed | edited | rejected, and where
-- checkFieldAction() blocks a field-level bulk confirm (review-gate.ts:89-97).
-- By the time a row reaches THIS table the line is, necessarily, already
-- individually confirmed. Therefore an unconfirmed prescription line is not a
-- state to be guarded — it is a state that must not be REPRESENTABLE:
--
--   1. confirmed_by / confirmed_at are NOT NULL — a line with no confirming
--      physician cannot be inserted at all.
--   2. CHECK (confirmed) — the column the spec names, pinned true. It cannot
--      be inserted false.
--   3. The 0013 immutability trigger — so the bulk-confirm UPDATE above does
--      not merely fail the CHECK, it raises before touching a row, exactly as
--      it does on tier2.notes and tier2.prescriptions.
--
-- Three independent guards, none of which is a convention. `confirmed` stays
-- as a column because the spec names it and exports read it; the CHECK is what
-- makes it honest.
--
-- ── WHY prescription_line MAY REPLACE THE JSONB, WHERE visit_note_field COULD
--    NOT REPLACE notes.fields ─────────────────────────────────────────────────
-- W4-d kept notes.fields because tier2.visit_note_field is necessarily MUTABLE
-- (review is what it exists for), so moving the signed note into it would have
-- traded a trigger-enforced legal guarantee for a convention (0063, lines
-- 16-45). That argument does not apply here, and the difference is the whole
-- reason W5-d can do what W4-d refused: tier2.prescription_line is immutable
-- too. It is a write-once projection of an already-signed document, and a
-- strict superset of the jsonb — every field of the `lines` payload,
-- including the point-in-time price snapshot, has a typed column below.
--
-- ── tier2.prescriptions.visit_id IS NULLABLE, AND THAT IS NOT AN OVERSIGHT ──
-- The spec anchors a prescription to the visit; ours anchors to the note
-- (note_id → notes.visit_id). Adding the direct anchor is right — a
-- prescription issued without a scribe note has nowhere else to hang — but the
-- 354 existing dev rows cannot be backfilled: tier2.prescriptions is immutable,
-- so UPDATE raises. Rather than disable the immutability trigger inside a
-- migration (which would set a far worse precedent than a nullable column),
-- the column is nullable and every new row populates it. Enforcement lives in
-- the writer, and the historical nulls are visibly historical.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- tier2.prescriptions — Phase D column additions (§3.4 :370-379)
-- ---------------------------------------------------------------------------
-- ADD COLUMN is DDL, not a row UPDATE, so the immutability trigger does not
-- fire. Nothing here rewrites an existing row.
ALTER TABLE tier2.prescriptions
  ADD COLUMN IF NOT EXISTS visit_id     UUID REFERENCES tier2.visits(id),
  ADD COLUMN IF NOT EXISTS kind         TEXT NOT NULL DEFAULT 'simple',
  -- Statutory numbering. The allocation SCHEME under the new PIAS is
  -- unpublished (state-platform-alignment.md §3.5), so these are recorded, not
  -- generated: a practice enters the series/number it was issued. No column
  -- here invents a number.
  ADD COLUMN IF NOT EXISTS cnas_series  TEXT,
  ADD COLUMN IF NOT EXISTS cnas_number  TEXT,
  ADD COLUMN IF NOT EXISTS issued_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmed_by UUID,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

ALTER TABLE tier2.prescriptions DROP CONSTRAINT IF EXISTS prescriptions_kind_check;
ALTER TABLE tier2.prescriptions
  ADD CONSTRAINT prescriptions_kind_check CHECK (kind IN ('simple', 'compensated'));

-- Lets prescription_line FK the full scoping tuple, the way notes does for
-- prescriptions (0013:43-44). A line can then never be attached to a
-- prescription belonging to another practice or physician.
ALTER TABLE tier2.prescriptions DROP CONSTRAINT IF EXISTS prescriptions_id_scope_unique;
ALTER TABLE tier2.prescriptions
  ADD CONSTRAINT prescriptions_id_scope_unique UNIQUE (id, practice_id, physician_id);

CREATE INDEX IF NOT EXISTS prescriptions_visit_idx ON tier2.prescriptions (visit_id);

-- ---------------------------------------------------------------------------
-- tier2.prescription_line — one row per medicine (§3.4 :381-400)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.prescription_line (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Referential integrity comes from the COMPOSITE FK at the bottom of this
  -- table, not from a plain FK to prescriptions(id): the composite one also
  -- pins the scoping tuple, so a line can never be attached to a prescription
  -- belonging to another practice or physician. There is deliberately no
  -- ON DELETE CASCADE — the parent is immutable, so a cascade would exist only
  -- as a route around the guard (and cascades bypass RLS, 0015:9).
  prescription_id UUID NOT NULL,
  practice_id     UUID NOT NULL,
  physician_id    UUID NOT NULL,
  -- Denormalised, matching notes/visits/lab_results. It is what lets the
  -- PATIENT PORTAL policy below read a patient's own lines directly, instead
  -- of an EXISTS subquery back through tier2.prescriptions on every row.
  patient_id      UUID NOT NULL REFERENCES tier2.patients(id),
  line_no         INTEGER NOT NULL,

  -- Nomenclator binding. NULL cim_code is a free-text line — permitted (a
  -- magistral preparation has no CIM) but visibly uncoded, never auto-mapped.
  cim_code        TEXT,
  -- Denormalised snapshot at issue time: a historical prescription must stay
  -- readable after the nomenclator is revised or the product withdrawn.
  commercial_name TEXT NOT NULL,
  dci             TEXT,

  dose            TEXT,
  frequency       TEXT,
  -- §3.4 specifies `duration_days int` alone. That would LOSE information:
  -- the shipped review surface captures duration as the physician says it
  -- ("7 zile", but also "la nevoie", "până la dispariția simptomelor"), and an
  -- integer column cannot hold the second kind. So the verbatim text is
  -- authoritative and the integer is DERIVED from it when it parses — exactly
  -- the value_text / value_num relationship established in 0062, and for the
  -- same reason: the record is what was written, the number is an index over it.
  duration_text   TEXT,
  duration_days   INTEGER,
  quantity        NUMERIC(10, 2),
  route           TEXT,

  -- Point-in-time snapshots so a historical prescription is REPRODUCIBLE
  -- (Phase D gate: "price/sublist snapshots resolve at issue date"). Resolved
  -- from tier1.medicines at the visit date by resolveMedicineAt(), never read
  -- live at render time.
  sublist         TEXT,
  reference_price NUMERIC(12, 4),
  retail_price    NUMERIC(12, 4),
  -- Beyond §3.4's three columns, and deliberately: the shipped resolver
  -- already returns these two, and dropping them would make the compensated
  -- amount unreconstructable from the record ("add, never weaken", §5.3).
  copay_percent   NUMERIC(5, 2),
  price_as_of     DATE,

  -- 🔴 The Phase D gate. See the header — this is pinned true, not defaulted
  -- false, because the review that sets it happens upstream in
  -- visit_note_field.line_statuses and a row cannot exist before it.
  confirmed       BOOLEAN NOT NULL DEFAULT true,
  confirmed_by    UUID NOT NULL,
  confirmed_at    TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (prescription_id, line_no),
  CONSTRAINT prescription_line_is_confirmed CHECK (confirmed),
  CONSTRAINT prescription_line_no_positive CHECK (line_no >= 1),
  FOREIGN KEY (prescription_id, practice_id, physician_id)
    REFERENCES tier2.prescriptions (id, practice_id, physician_id)
);

CREATE INDEX IF NOT EXISTS prescription_line_prescription_idx
  ON tier2.prescription_line (prescription_id, line_no);
-- "What has this practice prescribed" — the reporting and formulary query.
CREATE INDEX IF NOT EXISTS prescription_line_cim_idx
  ON tier2.prescription_line (practice_id, cim_code) WHERE cim_code IS NOT NULL;

-- ---------------------------------------------------------------------------
-- tier2.investigation_order — investigations ordered at a visit (§3.4 :403-416)
-- ---------------------------------------------------------------------------
-- ⚠️ NO WRITER YET, AND THAT IS STATED RATHER THAN HIDDEN. The ordering
-- surface arrives with W6 (specialty templates supply the field) and W7 (the
-- referral document that carries the order). The audit's own dead-code report
-- names tier1 `siui_status`/`siui_export_id` as the local precedent for what
-- pre-built-and-unused costs (0036_invoices.sql:23-25, referenced by exactly
-- their own Drizzle declarations and nothing else).
--
-- The difference here is deliberate and checkable: this table ships with RLS
-- isolation tests in tests/isolation/prescription-lines.test.ts, a named
-- consuming package, and a spec section. If W7 slips, this is a candidate for
-- the dead-code sweep on the same evidence standard as anything else — it is
-- not exempt because it was planned.
CREATE TABLE IF NOT EXISTS tier2.investigation_order (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id       UUID NOT NULL REFERENCES tier2.visits(id) ON DELETE CASCADE,
  practice_id    UUID NOT NULL,
  physician_id   UUID NOT NULL,
  patient_id     UUID NOT NULL REFERENCES tier2.patients(id),

  -- Opaque pointer to tier1.lab_tests, the appointments.patient_ref /
  -- lab_results.lab_test_ref pattern: no cross-schema FK. NULL = an
  -- investigation not in the catalogue, named in imaging_code or clinical_note.
  lab_test_ref   UUID,
  imaging_code   TEXT,
  cnas_code      TEXT,
  -- Resolved at ORDER date, same reproducibility rule as the prescription
  -- price snapshot above.
  cnas_tariff    NUMERIC(10, 2),
  referral_id    UUID,
  clinical_note  TEXT,
  urgency        TEXT NOT NULL DEFAULT 'routine'
    CHECK (urgency IN ('routine', 'urgent')),
  ordered_at     TIMESTAMPTZ,
  confirmed_by   UUID,
  confirmed_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT investigation_order_confirmation_is_paired CHECK (
    (confirmed_by IS NULL) = (confirmed_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS investigation_order_visit_idx
  ON tier2.investigation_order (visit_id);
CREATE INDEX IF NOT EXISTS investigation_order_patient_idx
  ON tier2.investigation_order (patient_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Immutability — the third guard (see header)
-- ---------------------------------------------------------------------------
-- Reuses tier2.forbid_record_mutation() from 0013. A prescription line is part
-- of a signed document: a correction issues a new prescription, it does not
-- edit an old one. This is also what makes the bulk-confirm UPDATE raise
-- rather than silently no-op.
DROP TRIGGER IF EXISTS prescription_line_immutable ON tier2.prescription_line;
CREATE TRIGGER prescription_line_immutable
  BEFORE UPDATE OR DELETE ON tier2.prescription_line
  FOR EACH ROW EXECUTE FUNCTION tier2.forbid_record_mutation();

-- investigation_order is NOT immutable: an order is confirmed, and may be
-- cancelled before it is acted on, so it has a mutable lifecycle a signed
-- prescription does not. Stated explicitly so the omission is not read as one.

-- ---------------------------------------------------------------------------
-- RLS — per-command, fail-closed, physician-scoped (0013:114-118 pattern)
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.prescription_line   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.prescription_line   FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.investigation_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.investigation_order FORCE  ROW LEVEL SECURITY;

-- Lines inherit the prescription's physician scoping exactly: a prescription
-- is the issuing physician's signed document, not the practice's.
DROP POLICY IF EXISTS prescription_line_select ON tier2.prescription_line;
CREATE POLICY prescription_line_select ON tier2.prescription_line
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
DROP POLICY IF EXISTS prescription_line_insert ON tier2.prescription_line;
CREATE POLICY prescription_line_insert ON tier2.prescription_line
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
-- UPDATE/DELETE policies exist ONLY so the immutability trigger REACHES the
-- owner's own rows and raises loudly, instead of a silent 0-row no-op — the
-- 0013:114-118 rationale, and the reason a bulk-confirm attempt is noisy.
DROP POLICY IF EXISTS prescription_line_mutate ON tier2.prescription_line;
CREATE POLICY prescription_line_mutate ON tier2.prescription_line
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
DROP POLICY IF EXISTS prescription_line_delete ON tier2.prescription_line;
CREATE POLICY prescription_line_delete ON tier2.prescription_line
  FOR DELETE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

-- The patient's own view (0032:72-84, re-pointed at the set-returning function
-- by 0046:41-43 — the scalar portal_patient_id() silently returned ONE
-- arbitrary row once a patient was bound at several practices). A patient may
-- READ the lines of their own prescription — it is the document they were
-- given — and nothing else. SELECT only: there is no portal INSERT/UPDATE/
-- DELETE policy, so no portal request can reach a prescription line as
-- anything but a reader.
DROP POLICY IF EXISTS prescription_line_select_portal ON tier2.prescription_line;
CREATE POLICY prescription_line_select_portal ON tier2.prescription_line
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

-- Investigation orders are practice-scoped: an assistant books the appointment
-- for the investigation and the front desk tracks it, so restricting reads to
-- the ordering physician would break the workflow the order exists to start.
-- The patient-visibility gate still applies on write.
DROP POLICY IF EXISTS investigation_order_select ON tier2.investigation_order;
CREATE POLICY investigation_order_select ON tier2.investigation_order
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
DROP POLICY IF EXISTS investigation_order_insert ON tier2.investigation_order;
CREATE POLICY investigation_order_insert ON tier2.investigation_order
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );
DROP POLICY IF EXISTS investigation_order_update ON tier2.investigation_order;
CREATE POLICY investigation_order_update ON tier2.investigation_order
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
