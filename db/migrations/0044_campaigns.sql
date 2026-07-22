-- W4 / TASK-112: GDPR-compliant B2B prospecting, per
-- docs/playbook-prospectare-conforma.md. ENTITY-first: the record is the
-- CABINET (CUI-keyed legal entity), not a person; personal contact data is
-- minimized (reception phone / cabinet email only — role addresses, not
-- private persons) under legitimate interest, with a mandatory opt-out
-- registry consulted before any outreach step.

CREATE TABLE tier1.cabinet_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  denumire VARCHAR(255) NOT NULL,
  cui VARCHAR(20) NOT NULL UNIQUE,
  specialitate VARCHAR(100),
  judet VARCHAR(60),
  oras VARCHAR(120),
  adresa VARCHAR(255),
  telefon_receptie VARCHAR(32),          -- the cabinet's public line, not a person's
  email_cabinet VARCHAR(255),            -- role address (office@...), not personal
  in_contract_cnas BOOLEAN,
  sursa VARCHAR(60) NOT NULL,            -- 'cjas', 'onrc', 'director_medical', 'manual'
  status VARCHAR(20) NOT NULL DEFAULT 'identificat'
    CHECK (status IN ('identificat','calificat','contactat','demo_programat',
                      'pilot','client','respins','inactiv')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX cabinet_targets_status_idx ON tier1.cabinet_targets (status);
CREATE INDEX cabinet_targets_judet_idx ON tier1.cabinet_targets (judet);

CREATE TRIGGER cabinet_targets_set_updated_at
  BEFORE UPDATE ON tier1.cabinet_targets
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- Opt-out registry: HASHES only (sha256 of the normalized value) — the
-- registry must outlive the data it blocks, without itself hoarding
-- contact data. Checked before every outreach-advancing transition.
CREATE TABLE tier1.prospect_opt_outs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('cui','phone','email')),
  value_hash CHAR(64) NOT NULL,
  reason VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (kind, value_hash)
);

-- Touch log: APPEND-ONLY — structurally, not by convention.
CREATE TABLE tier1.campaign_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_id UUID NOT NULL REFERENCES tier1.cabinet_targets(id) ON DELETE CASCADE,
  kind VARCHAR(15) NOT NULL
    CHECK (kind IN ('nota','apel','email','intalnire','demo','status')),
  summary VARCHAR(500) NOT NULL,
  actor VARCHAR(120) NOT NULL,           -- staff display name / 'superAdmin'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX campaign_activities_target_idx
  ON tier1.campaign_activities (target_id, created_at DESC);

REVOKE UPDATE, DELETE ON tier1.campaign_activities FROM tier1_worker;
