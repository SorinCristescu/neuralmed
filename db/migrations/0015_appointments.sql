-- ---------------------------------------------------------------------------
-- 0015: tier1.appointments (TASK-046) — per PRD § Data Model, FR-018
--
-- Appointments live in TIER1 (non-PHI), not tier2: the calendar, the slot
-- engine, and the WhatsApp reception agent all operate here without touching
-- the PHI tier's RLS. The link to the patient is an OPAQUE `patient_ref`
-- (tier2.patients.id) with NO cross-schema FK — integrity is the app's job
-- (+ the nightly consistency check). tier1 has no FORCE RLS, so every query
-- MUST scope by practice_id in the application layer.
--
-- Double-booking is prevented at the DB level (FR-018): a GiST exclusion
-- constraint forbids two overlapping appointments for the SAME physician.
-- btree_gist supplies the `=` operator class GiST needs for the scalar
-- physician_id alongside the range-overlap (&&) on the appointment window.
-- Cancelled appointments free their slot, so the constraint is PARTIAL
-- (status <> 'cancelled').
-- ---------------------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE tier1.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  -- Always a concrete doctor; "any available" requests are resolved to one at
  -- booking time (the chosen Slot carries the physicianId).
  physician_id UUID NOT NULL REFERENCES tier1.members(id),
  visit_type_id UUID NOT NULL REFERENCES tier1.visit_types(id),
  patient_ref UUID NOT NULL,                  -- opaque ref to tier2.patients.id
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'booked'
    CHECK (status IN ('booked','confirmed','completed','no_show','cancelled')),
  channel VARCHAR(15) NOT NULL
    CHECK (channel IN ('whatsapp','phone_ai','staff','portal')),
  reminder_t24_sent_at TIMESTAMPTZ,
  reminder_t2_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at),
  -- FR-018: no two live appointments overlap for one physician.
  CONSTRAINT appointments_no_double_booking
    EXCLUDE USING gist (
      physician_id WITH =,
      tstzrange(starts_at, ends_at) WITH &&
    ) WHERE (status <> 'cancelled')
);

-- Calendar views + slot-search overlap probes (per physician, by time).
CREATE INDEX appointments_practice_starts_idx
  ON tier1.appointments (practice_id, starts_at);
-- Reminder crons scan by status window.
CREATE INDEX appointments_practice_status_starts_idx
  ON tier1.appointments (practice_id, status, starts_at);
-- Fast per-physician overlap checks for the slot engine.
CREATE INDEX appointments_physician_starts_idx
  ON tier1.appointments (physician_id, starts_at);

CREATE TRIGGER appointments_set_updated_at
  BEFORE UPDATE ON tier1.appointments
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
