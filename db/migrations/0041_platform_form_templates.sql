-- W2 (completion plan; platform M2 remainder): platform-default form
-- templates. The starter library practices copy from stops being a code
-- constant and becomes operator-managed content — superAdmin CRUD on
-- /platform/databases (Formulare). Practices SNAPSHOT the schema at
-- createFromStarter time (their own version chain starts at v1), so rows
-- here need no version history; `key` keeps compatibility with the code
-- STARTERS (a platform row with the same key overrides it).
CREATE TABLE tier1.platform_form_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key VARCHAR(64) NOT NULL UNIQUE,
  kind VARCHAR(20) NOT NULL
    CHECK (kind IN ('clinical_note','previsit_intake','followup','consent','admin_doc')),
  name VARCHAR(160) NOT NULL,
  schema JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER platform_form_templates_set_updated_at
  BEFORE UPDATE ON tier1.platform_form_templates
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
