-- 0002_tier1_core.sql
-- Tier1 core tables (TASK-007): practices, members, visit_types,
-- member_availability, member_time_off — per PRD § Data Model — tier1.
-- Multi-physician clinics are core: specialty lives per member, visit types
-- bind to a specialty, and availability/time-off are per physician.
-- Run as `postgres` (0001 grants tier1_worker CRUD on new tier1 tables via
-- default privileges).

-- Shared updated_at trigger (PRD: "the coding agent adds updated_at
-- triggers uniformly").
CREATE OR REPLACE FUNCTION tier1.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TABLE tier1.practices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_org_id TEXT UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  specialty VARCHAR(100) NOT NULL,            -- practice default/primary; members carry their own
  whatsapp_number VARCHAR(32),                -- Twilio sender assigned to this practice
  voice_number VARCHAR(32),                   -- Twilio fallback number
  cnas_contracted BOOLEAN NOT NULL DEFAULT false,
  cnas_details JSONB,                         -- contract no., CUI, SIUI credentials refs
  subscription_tier VARCHAR(20) NOT NULL DEFAULT 'starter'
    CHECK (subscription_tier IN ('starter','professional','premium')),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  settings JSONB NOT NULL DEFAULT '{}',       -- hours, ring-timeout, locale, etc.
  onboarding_state VARCHAR(30) NOT NULL DEFAULT 'created'
    CHECK (onboarding_state IN ('created','team','forms','operational','active')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tier1.members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  clerk_user_id TEXT NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('physician','assistant','admin')),
  display_name VARCHAR(255) NOT NULL,
  specialty VARCHAR(100),                     -- physicians only; NULL for assistant/admin
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (practice_id, clerk_user_id)
);
CREATE INDEX members_practice_idx ON tier1.members (practice_id);

CREATE TABLE tier1.visit_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,                 -- 'Consultație cardiologie inițială'
  specialty VARCHAR(100) NOT NULL,            -- eligible physicians = members with matching specialty
  duration_min INT NOT NULL DEFAULT 30,
  price_cents INT NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'RON',
  note_template_id UUID,                      -- FK to tier1.form_templates added in Phase 1 (table lands there)
  intake_template_id UUID,                    -- FK to tier1.form_templates added in Phase 1
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX visit_types_practice_idx ON tier1.visit_types (practice_id);

-- Per-physician working hours. Replaces practice-wide hours as the
-- slot-engine input (FR-018).
CREATE TABLE tier1.member_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES tier1.members(id) ON DELETE CASCADE,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),  -- 0 = Monday
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);
CREATE INDEX member_availability_member_idx
  ON tier1.member_availability (member_id, weekday);

-- Per-physician exceptions: vacation, conference, ad-hoc unavailability.
CREATE TABLE tier1.member_time_off (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES tier1.members(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  reason VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX member_time_off_member_idx
  ON tier1.member_time_off (member_id, starts_at);

-- updated_at triggers, uniformly.
CREATE TRIGGER practices_set_updated_at
  BEFORE UPDATE ON tier1.practices
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
CREATE TRIGGER members_set_updated_at
  BEFORE UPDATE ON tier1.members
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
CREATE TRIGGER visit_types_set_updated_at
  BEFORE UPDATE ON tier1.visit_types
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
CREATE TRIGGER member_availability_set_updated_at
  BEFORE UPDATE ON tier1.member_availability
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
CREATE TRIGGER member_time_off_set_updated_at
  BEFORE UPDATE ON tier1.member_time_off
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
