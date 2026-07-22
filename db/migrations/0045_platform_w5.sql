-- W5 (TASK-114/115/116): platform cross-client reporting rollup, staff push
-- subscriptions, and the prospect demo-booking path.

-- TASK-114: nightly per-practice rollup of tier2 counts (counts ONLY — no
-- clinical content ever leaves tier2). Idempotent upsert key (day,
-- practice).
CREATE TABLE tier1.platform_daily_stats (
  day DATE NOT NULL,
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  confirmed_notes INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (day, practice_id)
);

-- TASK-115: web-push for PLATFORM STAFF (keyed on the Clerk user — staff
-- are not tier1.members). Same endpoint-allowlist discipline as the
-- practice table (enforced in code, TASK-063 SSRF review).
CREATE TABLE tier1.platform_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX platform_push_user_idx
  ON tier1.platform_push_subscriptions (clerk_user_id);

-- TASK-116: prospect demo bookings — a NEW, deliberately tiny path
-- (the patient booking engine is patient/RLS-coupled and not reusable).
-- B2B entity contact data under legitimate interest; linked to a campaign
-- target when one matches.
CREATE TABLE tier1.demo_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cabinet_target_id UUID REFERENCES tier1.cabinet_targets(id) ON DELETE SET NULL,
  practice_name VARCHAR(255) NOT NULL,
  contact_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(32),
  preferred_window VARCHAR(200),            -- free text; founder confirms by reply
  message VARCHAR(2000),
  status VARCHAR(12) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','confirmed','done','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX demo_bookings_status_idx ON tier1.demo_bookings (status, created_at DESC);
