-- 0066_platform_template_specialty.sql
--
-- W6 / spec Phase E: bind a platform starter template to a specialty.
-- Spec: docs/patient-record-implementation-en.md §8.3 (:913-934), §6.
--
-- The code STARTERS carry their specialty in the registry (starters/types.ts
-- `Starter.specialty`), which needs no schema. This column exists for the case
-- the registry cannot cover: a platform template authored in the operator UI
-- under a key that has NO code fallback. Without it, an operator could publish
-- a neurology note and the catalogue would have no way to know it was one.
--
-- ⚠️ IT ORDERS THE CATALOGUE; IT NEVER RESTRICTS IT. §6 of the spec is explicit
-- that specialties and competences drive which templates are OFFERED, never
-- which are allowed. listStarterCatalogue() sorts a physician's own specialty
-- first and returns everything else after it. A filter here would silently
-- become a permission check nobody wrote down, and a physician with a
-- competence outside their registered specialty would be locked out of the
-- template they need.
--
-- Nullable on purpose: consents, intakes and admin forms belong to no
-- specialty, and NULL is the honest value for them rather than a sentinel.
--
-- Run as `postgres`.

ALTER TABLE tier1.platform_form_templates
  ADD COLUMN IF NOT EXISTS specialty TEXT REFERENCES tier1.specialty(code);

-- "Which templates exist for this specialty" — the catalogue's ordering query.
CREATE INDEX IF NOT EXISTS platform_form_templates_specialty_idx
  ON tier1.platform_form_templates (specialty) WHERE specialty IS NOT NULL;
