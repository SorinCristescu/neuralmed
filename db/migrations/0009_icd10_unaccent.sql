-- 0009_icd10_unaccent.sql
-- Diacritic-insensitive ICD-10 search (TASK-028): physicians type
-- "fibrilatie" and must hit "Fibrilație". unaccent() isn't IMMUTABLE (its
-- dictionary is a parameter), so the standard immutable wrapper makes it
-- indexable; the trigram GIN index moves onto the unaccented expression.
-- Run as `postgres`.

CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE OR REPLACE FUNCTION public.f_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT public.unaccent('public.unaccent', $1) $$;

DROP INDEX IF EXISTS tier1.icd10_codes_label_trgm_idx;
CREATE INDEX icd10_codes_label_trgm_idx
  ON tier1.icd10_codes
  USING GIN (public.f_unaccent(label_ro) public.gin_trgm_ops);
