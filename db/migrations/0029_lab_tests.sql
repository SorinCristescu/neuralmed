-- Lab test catalogue (tier1, non-PHI). One row per test per source, scraped
-- from commercial lab sites (Synevo = prices; MedLife = descriptions). Kept
-- per-source (tagged by `source`) — cross-source unification is a later step.
CREATE TABLE IF NOT EXISTS tier1.lab_tests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source        TEXT NOT NULL,                       -- 'synevo' | 'medlife'
  name          TEXT NOT NULL,
  slug          TEXT,
  source_url    TEXT NOT NULL,
  category      TEXT,
  subcategory   TEXT,
  price_cents   INTEGER,                             -- Synevo; null for MedLife
  currency      CHAR(3) NOT NULL DEFAULT 'RON',
  description   TEXT,                                -- MedLife; null for Synevo
  active        BOOLEAN NOT NULL DEFAULT true,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS lab_tests_source_url_idx
  ON tier1.lab_tests (source, source_url);
CREATE INDEX IF NOT EXISTS lab_tests_source_idx ON tier1.lab_tests (source);
CREATE INDEX IF NOT EXISTS lab_tests_category_idx ON tier1.lab_tests (category);
CREATE INDEX IF NOT EXISTS lab_tests_name_trgm_idx
  ON tier1.lab_tests USING GIN (public.f_unaccent(name) public.gin_trgm_ops);
