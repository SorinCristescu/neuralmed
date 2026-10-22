-- 0100 — platform templates every cabinet gets (docs/plans/formulare-pacient-e2e.md, Pas 3b).
--
-- applies_to_all: Platformă → Șabloane → «Activ în toate cabinetele». Each
-- cabinet without its own copy gets a PUBLISHED copy: when the flag is set,
-- when a cabinet is created, and at every new platform version.
--
-- managed_by_platform: a cabinet copy the platform put there and keeps up to
-- date. It turns false the moment the cabinet publishes its own version, and
-- from then on new platform versions are only offered, never imposed.

ALTER TABLE tier1.platform_form_templates
  ADD COLUMN IF NOT EXISTS applies_to_all BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE tier1.form_templates
  ADD COLUMN IF NOT EXISTS managed_by_platform BOOLEAN NOT NULL DEFAULT false;
