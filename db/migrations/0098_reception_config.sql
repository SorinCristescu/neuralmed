-- 0098_reception_config.sql
-- Configurare recepție (docs/plans/receptie-ai-v2.md §11): the phone
-- receptionist's editable prompt, fixed phrases and policies, without a
-- redeploy. ONE global configuration (all cabinets): an editable draft plus
-- immutable published versions; live calls read the active version. The JSON
-- shape is src/features/reception/config/schema.ts (re-validated on read;
-- every field optional = the text in the code). No patient data.
-- Tier1, no RLS: guarded in code by the `reception` platform capability
-- (superAdmin-only). Run as `postgres`.

CREATE TABLE tier1.reception_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),   -- single row
  draft JSONB NOT NULL DEFAULT '{}'::jsonb,
  active_version_id UUID,
  updated_by TEXT,                                    -- staff clerk user id
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER reception_config_set_updated_at
  BEFORE UPDATE ON tier1.reception_config
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- Published versions: APPEND-ONLY. What ran on a call can always be looked up.
CREATE TABLE tier1.reception_config_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version INTEGER NOT NULL UNIQUE,
  config JSONB NOT NULL,
  note VARCHAR(300),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

REVOKE UPDATE, DELETE ON tier1.reception_config_versions FROM tier1_worker;

ALTER TABLE tier1.reception_config
  ADD CONSTRAINT reception_config_active_version_fk
  FOREIGN KEY (active_version_id) REFERENCES tier1.reception_config_versions(id);

INSERT INTO tier1.reception_config (id) VALUES (1) ON CONFLICT DO NOTHING;
