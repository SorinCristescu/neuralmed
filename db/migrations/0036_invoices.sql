-- 0036: tier1.invoices (TASK-066, PRD § Data Model, FR-026). Invoices are
-- tier1 BUSINESS data — amounts, a practice-scoped number series, service
-- lines — with the patient referenced by the opaque tier1 patient_ref (no
-- cross-schema FK, same pattern as appointments). No clinical content, so no
-- RLS: tier1_worker is app-scoped and reads are practice-filtered in code.
--
-- Generated as 'draft' by the daily job from CONFIRMED visits; issue/void is
-- the lifecycle. `seq` is the practice-scoped running number (stable ordering
-- + uniqueness); `number` is its human-facing formatted form.

CREATE TABLE tier1.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES tier1.appointments(id),
  patient_ref UUID NOT NULL,
  seq INT NOT NULL,                            -- practice-scoped running number
  number VARCHAR(40) NOT NULL,                 -- formatted series, e.g. '2026-000123'
  lines JSONB NOT NULL,                        -- [{code, description, qty, unit_cents}]
  total_cents INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'RON',
  status VARCHAR(15) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'issued', 'paid', 'void')),
  siui_status VARCHAR(15) NOT NULL DEFAULT 'na'
    CHECK (siui_status IN ('na', 'pending', 'validated', 'exported')),
  siui_export_id UUID,
  issued_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (practice_id, number),
  UNIQUE (practice_id, seq),
  -- One invoice per appointment (the daily job's anti-double-invoice guard).
  UNIQUE (appointment_id)
);

CREATE INDEX invoices_practice_status_idx ON tier1.invoices (practice_id, status);

CREATE TRIGGER invoices_set_updated_at
  BEFORE UPDATE ON tier1.invoices
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
