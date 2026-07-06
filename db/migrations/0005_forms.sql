-- 0005_forms.sql
-- Form template tables (TASK-015): form_templates, form_template_versions
-- per PRD § Data Model — tier1 + § FormSchema. The version rows hold the
-- FormSchema JSONB (the extraction contract); published versions are
-- IMMUTABLE, enforced by a trigger (FR-004) — every note/intake/draft
-- references its exact template_version_id forever.
-- Also closes the FKs 0002 deferred: visit_types.note_template_id /
-- intake_template_id → form_templates.
-- Run as `postgres` (0001 grants tier1_worker CRUD on new tier1 tables via
-- default privileges).

CREATE TABLE tier1.form_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  kind VARCHAR(20) NOT NULL
    CHECK (kind IN ('clinical_note','previsit_intake','followup','consent','admin_doc')),
  name VARCHAR(160) NOT NULL,
  status VARCHAR(15) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  current_version INT NOT NULL DEFAULT 0,     -- 0 = never published
  source VARCHAR(20) NOT NULL DEFAULT 'builder'
    CHECK (source IN ('builder','ai_upload','starter_template')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX form_templates_practice_idx ON tier1.form_templates (practice_id, kind);

CREATE TABLE tier1.form_template_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES tier1.form_templates(id) ON DELETE CASCADE,
  version INT NOT NULL,
  schema JSONB NOT NULL,                      -- FormSchema; IMMUTABLE once published
  published_by UUID REFERENCES tier1.members(id),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (template_id, version),
  CHECK (version > 0)
);
CREATE INDEX form_template_versions_template_idx
  ON tier1.form_template_versions (template_id, version DESC);

-- FR-004: published versions are immutable. The publish transition itself
-- (OLD.published_at IS NULL → value) is the last allowed UPDATE; any UPDATE
-- on an already-published row raises. DELETE stays possible only via the
-- template/practice CASCADE (export-first offboarding).
CREATE OR REPLACE FUNCTION tier1.forbid_published_version_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'form_template_versions row % is published and immutable', OLD.id
      USING ERRCODE = 'raise_exception';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER form_template_versions_immutable
  BEFORE UPDATE ON tier1.form_template_versions
  FOR EACH ROW EXECUTE FUNCTION tier1.forbid_published_version_update();

-- updated_at triggers, uniformly.
CREATE TRIGGER form_templates_set_updated_at
  BEFORE UPDATE ON tier1.form_templates
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
CREATE TRIGGER form_template_versions_set_updated_at
  BEFORE UPDATE ON tier1.form_template_versions
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- FKs deferred from 0002: a visit type points at its note/intake templates.
-- SET NULL (not CASCADE): deleting a template must never take the visit type
-- with it — the schedule keeps working, the assignment just empties.
ALTER TABLE tier1.visit_types
  ADD CONSTRAINT visit_types_note_template_fk
    FOREIGN KEY (note_template_id) REFERENCES tier1.form_templates(id) ON DELETE SET NULL,
  ADD CONSTRAINT visit_types_intake_template_fk
    FOREIGN KEY (intake_template_id) REFERENCES tier1.form_templates(id) ON DELETE SET NULL;
