-- 0081_platform_template_draft.sql
--
-- Platform templates are now edited in the visual builder (the same one
-- practices use) instead of a JSON textarea. The builder autosaves, and an
-- autosave must not publish: every save to `schema` bumps `version`, which
-- tells every practice fork "an update is waiting". So the builder writes to
-- draft_schema, and only Publish copies it to schema (and bumps version).
--
-- Run as `postgres`.
ALTER TABLE tier1.platform_form_templates
  ADD COLUMN IF NOT EXISTS draft_schema JSONB;
