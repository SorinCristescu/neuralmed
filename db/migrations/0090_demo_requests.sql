-- 0090_demo_requests.sql
-- Demo requests from the "Programează o demonstrație" form on /contact.
-- Replaces tier1.demo_bookings (0045): same fields, but the preferred days
-- are real dates (date[]) instead of a formatted text line. Tier1: B2B
-- contact data of prospects, no PHI. Read by the platform (Campanii and
-- Baze de date → Cereri demo); written only by the public requestDemo action.
-- demo_bookings held only isolation-test rows, so nothing is copied over.

CREATE TABLE tier1.demo_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Best-effort link to the campaign pipeline (same cabinet name).
  cabinet_target_id UUID REFERENCES tier1.cabinet_targets(id) ON DELETE SET NULL,
  practice_name VARCHAR(255) NOT NULL,
  contact_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL,            -- stored lower-cased
  phone VARCHAR(32),
  address VARCHAR(300),
  city VARCHAR(80),
  preferred_dates DATE[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(preferred_dates) <= 5),
  message VARCHAR(2000),
  status VARCHAR(12) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','confirmed','done','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX demo_requests_status_idx ON tier1.demo_requests (status, created_at DESC);
CREATE INDEX demo_requests_email_idx ON tier1.demo_requests (email, created_at DESC);
