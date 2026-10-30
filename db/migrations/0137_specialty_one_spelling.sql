-- 0137: one spelling per specialty (ticket #168).
--
-- The cabinet's specialty list (src/features/onboarding/specialties.ts) now
-- uses the catalogue codes (tier1.specialty, db/seeds/specialty-ro.ts), the
-- same codes the specialty templates and `appliesTo` use. Rows saved before
-- carry the old slugs or a free-text label; this rewrites them so a family
-- medicine cabinet matches its templates and physicians match visit types.
-- Unknown values are left as they are. Idempotent. Run as `postgres`.

BEGIN;

CREATE TEMP TABLE specialty_alias (old TEXT PRIMARY KEY, code TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO specialty_alias (old, code) VALUES
  ('medicina_de_familie', 'medicina_familie'),
  ('medicină de familie', 'medicina_familie'),
  ('medicina de familie', 'medicina_familie'),
  ('dermatologie', 'dermatovenerologie'),
  ('diabet_si_nutritie', 'diabet'),
  ('diabet și boli de nutriție', 'diabet'),
  ('ortopedie', 'ortopedie_traumatologie'),
  ('ortopedie și traumatologie', 'ortopedie_traumatologie'),
  ('cardiologie', 'cardiologie');

UPDATE tier1.practices t SET specialty = a.code
  FROM specialty_alias a
 WHERE lower(trim(t.specialty)) = a.old AND t.specialty <> a.code;

UPDATE tier1.members t SET specialty = a.code
  FROM specialty_alias a
 WHERE lower(trim(t.specialty)) = a.old AND t.specialty <> a.code;

UPDATE tier1.visit_types t SET specialty = a.code
  FROM specialty_alias a
 WHERE lower(trim(t.specialty)) = a.old AND t.specialty <> a.code;

COMMIT;
