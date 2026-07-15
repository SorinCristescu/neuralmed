-- 0020_medicines.sql
-- Romanian medicines reference database (docs/brief-medicines-db.md §3):
-- ANMDMR nomenclator identity + SCD2-versioned CANAMED prices and CNAS
-- reimbursement, with full source provenance (snapshots, staging, sync runs,
-- anomalies). Public reference data — tier1, NO PHI, never tier2 (§2.1).
-- Also creates tier1.supplements as a structurally isolated entity (§8:
-- deliberately NO foreign key to medicines — supplements must never be
-- conflated with medicines; ingestion deferred, boundary built now).
-- Run as `postgres` (0001 default privileges grant tier1_worker CRUD).

-- ── Source tracking ────────────────────────────────────────────
CREATE TABLE tier1.med_source_snapshot (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source        TEXT NOT NULL CHECK (source IN ('anmdmr','canamed','cnas')),
  source_url    TEXT NOT NULL,
  fetched_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sha256        TEXT NOT NULL,          -- content hash → change detection (§5.1)
  bytes         INT,
  schema_finger TEXT,                   -- hash of normalised column headers (§4.2)
  status        TEXT NOT NULL CHECK (status IN ('fetched','parsed','applied','failed','unchanged')),
  raw_path      TEXT,                   -- object storage ref to the original file
  UNIQUE (source, sha256)               -- same content never processed twice (§2.5)
);

-- Raw rows, untyped, exactly as parsed — trace back to source.
CREATE TABLE tier1.med_staging_raw (
  snapshot_id   UUID REFERENCES tier1.med_source_snapshot(id) ON DELETE CASCADE,
  source_row    INT,
  raw           JSONB NOT NULL
);
CREATE INDEX med_staging_raw_snapshot_idx ON tier1.med_staging_raw (snapshot_id);

-- ── Canonical identity (current state) ─────────────────────────
CREATE TABLE tier1.medicines (
  cim_code        TEXT PRIMARY KEY,
  commercial_name TEXT NOT NULL,
  dci             TEXT,                 -- active substance
  atc_code        TEXT,
  pharm_form      TEXT,
  concentration   TEXT,
  package         TEXT,
  mah             TEXT,                 -- marketing authorisation holder
  app_number      TEXT,
  app_status      TEXT,                 -- authorised / suspended / withdrawn
  rcp_url         TEXT,                 -- official RCP PDF link, discovered from the
                                        -- nomenclator — NEVER constructed (§9.2)
  first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  active          BOOLEAN NOT NULL DEFAULT true   -- false when it leaves the nomenclator
);
-- Dual-name search (commercial + DCI, §7.1) — diacritic-insensitive trigram,
-- same proven pattern as icd10 (0009).
CREATE INDEX medicines_name_trgm_idx
  ON tier1.medicines
  USING GIN (public.f_unaccent(commercial_name) public.gin_trgm_ops);
CREATE INDEX medicines_dci_trgm_idx
  ON tier1.medicines
  USING GIN (public.f_unaccent(COALESCE(dci, '')) public.gin_trgm_ops);

-- ── Versioned price (SCD2, §2.2) ───────────────────────────────
CREATE TABLE tier1.medicine_prices (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cim_code        TEXT NOT NULL REFERENCES tier1.medicines(cim_code),
  price_producer  NUMERIC(12,4),
  price_wholesale NUMERIC(12,4),
  price_retail    NUMERIC(12,4),
  valid_from      DATE NOT NULL,
  valid_to        DATE,                 -- NULL = current
  snapshot_id     UUID REFERENCES tier1.med_source_snapshot(id)
);
CREATE UNIQUE INDEX medicine_prices_cim_valid_idx
  ON tier1.medicine_prices (cim_code, valid_from);
CREATE INDEX medicine_prices_current_idx
  ON tier1.medicine_prices (cim_code) WHERE valid_to IS NULL;

-- ── Versioned reimbursement (SCD2) ─────────────────────────────
CREATE TABLE tier1.medicine_reimbursement (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cim_code        TEXT NOT NULL REFERENCES tier1.medicines(cim_code),
  sublist         TEXT NOT NULL CHECK (sublist IN ('A','B','C1','C2','C3','D','E1','E2')),
  reference_price NUMERIC(12,4),
  copay_percent   NUMERIC(5,2),
  valid_from      DATE NOT NULL,
  valid_to        DATE,
  snapshot_id     UUID REFERENCES tier1.med_source_snapshot(id)
);
CREATE UNIQUE INDEX medicine_reimbursement_cim_sublist_valid_idx
  ON tier1.medicine_reimbursement (cim_code, sublist, valid_from);
CREATE INDEX medicine_reimbursement_current_idx
  ON tier1.medicine_reimbursement (cim_code) WHERE valid_to IS NULL;

-- ── Food supplements — SEPARATE ENTITY, not medicines (§8) ──────────
-- Not regulated by ANMDMR. No CIM code, no DCI, no price, no reimbursement.
-- Deliberately NOT joined to tier1.medicines (no FK — asserted in tests).
-- Never prescribable, never in medicine autocomplete. Ingestion deferred.
CREATE TABLE tier1.supplements (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notif_number       TEXT,               -- certificate of notification number
  notif_series       TEXT,
  product_name       TEXT NOT NULL,
  holder             TEXT,               -- notification holder
  authority          TEXT NOT NULL CHECK (authority IN
    ('crsp_cluj','crsp_iasi','crsp_timisoara','crsp_galati','crsp_craiova','snpmaps_iba','insp')),
  ordinance          TEXT,               -- '244' | '1228' | '1946' | 'legea_56_2021'
  notif_year         INT,
  source_snapshot_id UUID REFERENCES tier1.med_source_snapshot(id),
  active             BOOLEAN NOT NULL DEFAULT true,
  data_quality       TEXT NOT NULL DEFAULT 'low'   -- honest marker: fragmented source
);
CREATE INDEX supplements_name_trgm_idx
  ON tier1.supplements
  USING GIN (public.f_unaccent(product_name) public.gin_trgm_ops);

-- ── Sync audit + anomalies (§5) ────────────────────────────────
CREATE TABLE tier1.med_sync_run (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source        TEXT NOT NULL CHECK (source IN ('anmdmr','canamed','cnas','rcp','staleness')),
  started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at   TIMESTAMPTZ,
  outcome       TEXT CHECK (outcome IN
    ('unchanged','applied','escalated','failed','source_unavailable')),
  rows_in       INT,
  rows_added    INT,
  rows_changed  INT,
  rows_removed  INT,
  error         TEXT
);
CREATE INDEX med_sync_run_source_idx ON tier1.med_sync_run (source, started_at DESC);

CREATE TABLE tier1.med_sync_anomaly (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id        UUID REFERENCES tier1.med_sync_run(id),
  kind          TEXT NOT NULL,          -- §4.3: schema_drift | price_jump | mass_change |
                                        -- row_count_drop | withdrawn_active_medicine |
                                        -- status_change | parse_error | discovery_empty |
                                        -- staleness | rcp_slice_degraded
  payload       JSONB NOT NULL,
  resolved      BOOLEAN NOT NULL DEFAULT false,
  resolution    JSONB,                  -- the human decision, auditable
  resolved_by   TEXT,
  resolved_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX med_sync_anomaly_open_idx
  ON tier1.med_sync_anomaly (created_at DESC) WHERE NOT resolved;
