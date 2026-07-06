-- 0007_form_draft_error.sql
-- US-002 edge (TASK-023): when the AI drafting job cannot parse/draft an
-- uploaded document, the failure lands on the template so the builder can
-- surface it and offer the starter/manual paths. Cleared by the next
-- successful draft or manual save.

ALTER TABLE tier1.form_templates ADD COLUMN draft_error TEXT;
