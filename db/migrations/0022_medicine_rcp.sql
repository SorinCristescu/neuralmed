-- 0022_medicine_rcp.sql
-- RCP (Rezumatul Caracteristicilor Produsului) documents — the Romanian SmPC
-- (docs/brief-medicines-db.md §9). Official, public, per-medicine PDFs from
-- ANMDMR. Stored for VERBATIM RETRIEVAL ONLY (§2.11): section 4.5 is sliced
-- deterministically (no LLM, ever, §9.3), displayed byte-for-byte, and if the
-- slice fails the UI shows only the official PDF link. NEVER interpreted,
-- never cross-referenced between medicines (§2.12).
-- Run as `postgres`.

CREATE TABLE tier1.medicine_rcp (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cim_code      TEXT NOT NULL REFERENCES tier1.medicines(cim_code),
  rcp_url       TEXT NOT NULL,          -- official ANMDMR PDF URL (discovered, §9.2)
  rcp_version   DATE NOT NULL,          -- version date from the URL/nomenclator
  sha256        TEXT NOT NULL,
  raw_path      TEXT NOT NULL,          -- object storage: the original PDF
  full_text     TEXT,                   -- deterministic extraction, whole doc
  section_4_5   TEXT,                   -- verbatim slice of §4.5
  slice_ok      BOOLEAN NOT NULL DEFAULT false,  -- false → link full PDF only
  fetched_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  superseded_at TIMESTAMPTZ,            -- NULL = current version
  UNIQUE (cim_code, sha256)
);
CREATE INDEX medicine_rcp_current_idx
  ON tier1.medicine_rcp (cim_code) WHERE superseded_at IS NULL;
