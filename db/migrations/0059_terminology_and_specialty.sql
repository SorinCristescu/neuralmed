-- 0059_terminology_and_specialty.sql
--
-- W1 foundations for the patient-record programme: the controlled vocabulary
-- every clinical statement binds to, plus the specialty/competence catalogue.
-- Spec: docs/patient-record-implementation-en.md §3.1, §3.7, §4.
--
-- WHY THIS EXISTS. Free text is the enemy of a usable record: "penicilină",
-- "Penicilina" and "alergie la peniciline" are three unrelated strings, and a
-- record built from them cannot support a safety check, a report, or a DES
-- export. Every statement about allergies, conditions, procedures, family
-- history, risk factors and immunisations — whether the patient declares it in
-- a pre-visit form or the physician records it in consultation — comes from
-- the SAME list with the SAME stable codes (§4).
--
-- ⚠️ THE ONE RULE THAT MUST NOT BE BROKEN (audit R8):
--   `terminology_item.code` is the identity. It is internal, stable, and never
--   reused. `icd10_code` / `atc_code` / `cim_code` are BINDINGS, not identity.
--   Clinical rows reference the internal code — never an ICD-10 or ATC string.
--   This is what keeps a future licensed vocabulary (SNOMED CT, Track B) an
--   ADDITIVE column plus a mapping pass, instead of a rewrite of every
--   clinical row ever written.
--
-- TIER PLACEMENT (spec §2, non-negotiable): all of this is tier1 — it is
-- reference data and configuration, never attached to an identified patient.
-- A list is tier1; a patient's selection from it is tier2.
--
-- ⚠️ tier1 has no FORCE RLS (see db/migrations/0015_appointments.sql:9), so
-- every query against the practice-scoped tables below — practice_terminology_
-- item, terminology_uncoded — MUST scope by practice_id in the application
-- layer. The platform-owned tables are deliberately shared across practices.
--
-- Grants are automatic: ALTER DEFAULT PRIVILEGES in 0001 gives tier1_worker
-- CRUD on anything `postgres` creates in tier1. Run as `postgres`.

-- ---------------------------------------------------------------------------
-- Specialty catalogue (§3.1)
-- ---------------------------------------------------------------------------
-- ⚠️ The seeded list (§9 of the spec) "reflects the established structure, not
-- a legally certified extract" (spec :1042) and is amended by ministerial
-- order. It MUST be verified against the current Ministry of Health
-- nomenclature before go-live — tracked as open input I-4.
CREATE TABLE IF NOT EXISTS tier1.specialty (
  code                TEXT PRIMARY KEY,              -- stable internal code, e.g. 'cardiologie'
  name_ro             TEXT NOT NULL,
  name_en             TEXT,
  category            TEXT NOT NULL
    CHECK (category IN ('clinical', 'pediatric', 'surgical', 'paraclinical', 'dental', 'pharmacy')),
  parent_code         TEXT REFERENCES tier1.specialty(code),  -- subspecialty / pediatric variant
  is_pediatric        BOOLEAN NOT NULL DEFAULT false,
  cnas_code           TEXT,                          -- CNAS/SIUI reporting code — open input I-3
  -- The platform starter clinical template for this specialty. Deliberately
  -- NOT an FK yet: specialty templates arrive in W6, and coupling W1 to a
  -- table whose ownership semantics change again in W8 (platform forking)
  -- buys nothing. Add the constraint when the targets exist.
  default_template_id UUID,
  active              BOOLEAN NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS specialty_parent_idx ON tier1.specialty (parent_code);
CREATE INDEX IF NOT EXISTS specialty_active_idx ON tier1.specialty (active) WHERE active;
CREATE INDEX IF NOT EXISTS specialty_name_trgm_idx
  ON tier1.specialty USING GIN (public.f_unaccent(name_ro) public.gin_trgm_ops);

-- Complementary competences (*atestate de studii complementare*, §3.1). Not
-- specialties, but they change what a physician documents — echocardiography,
-- digestive endoscopy, palliative care. They drive which templates are
-- OFFERED, never which are allowed (spec :1065).
CREATE TABLE IF NOT EXISTS tier1.competence (
  code        TEXT PRIMARY KEY,
  name_ro     TEXT NOT NULL,
  applies_to  TEXT[] NOT NULL DEFAULT '{}',          -- specialty codes it commonly attaches to
  active      BOOLEAN NOT NULL DEFAULT true
);

-- ---------------------------------------------------------------------------
-- Controlled terminology (§3.7, §4)
-- ---------------------------------------------------------------------------

-- A list. One row per vocabulary (allergens, conditions, procedures, ...).
CREATE TABLE IF NOT EXISTS tier1.terminology (
  code                      TEXT PRIMARY KEY,        -- 'allergen'|'condition'|...
  name_ro                   TEXT NOT NULL,
  name_en                   TEXT,
  coding_system             TEXT,                    -- 'icd10'|'atc'|'cim'|'internal'
  allows_practice_extension BOOLEAN NOT NULL DEFAULT true,
  -- The "other, specify" escape hatch (§4.4). When true, an uncoded entry is
  -- permitted — but it is MARKED as uncoded and logged in terminology_uncoded.
  -- Never silently discarded, never auto-mapped to a "close enough" code.
  allows_free_text          BOOLEAN NOT NULL DEFAULT true,
  patient_facing            BOOLEAN NOT NULL DEFAULT true
);

-- Platform-maintained entries — the shared vocabulary.
--
-- TWO LABELS PER ENTRY (§4.2) is the key design decision of this whole table:
-- the patient sees `label_patient` ("Tensiune arterială mare"), the physician
-- sees `label_clinical` ("Hipertensiune arterială esențială"), and the STORED
-- VALUE IS THE CODE. One entity, two renderings — this is what makes a patient
-- declaration and a physician record the same data rather than two strings
-- that happen to be about the same thing.
CREATE TABLE IF NOT EXISTS tier1.terminology_item (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  terminology_code     TEXT NOT NULL REFERENCES tier1.terminology(code) ON DELETE RESTRICT,
  code                 TEXT NOT NULL,                -- ⚠️ IDENTITY. Stable, never reused.
  label_patient        TEXT NOT NULL,                -- plain language, shown in the portal
  label_clinical       TEXT NOT NULL,                -- clinical term, shown to the physician
  label_en             TEXT,
  synonyms             TEXT[] NOT NULL DEFAULT '{}', -- lay phrasings + abbreviations, search aid
  -- Bindings, NOT identity. See the R8 note in the file header.
  icd10_code           TEXT,
  atc_code             TEXT,
  cim_code             TEXT,
  -- Allergen class hierarchy (§4.3): a patient may know only "penicillin"
  -- while a physician records the specific substance. Recording at CLASS level
  -- is legitimate and must never be forced down to a substance the patient
  -- cannot know.
  parent_id            UUID REFERENCES tier1.terminology_item(id) ON DELETE SET NULL,
  category             TEXT,
  patient_selectable   BOOLEAN NOT NULL DEFAULT true,
  physician_selectable BOOLEAN NOT NULL DEFAULT true,
  active               BOOLEAN NOT NULL DEFAULT true,
  version              INTEGER NOT NULL DEFAULT 1,
  source               TEXT,                         -- provenance: 'anmdmr_atc'|'icd10'|'manual'|...
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (terminology_code, code)
);

CREATE INDEX IF NOT EXISTS terminology_item_list_idx
  ON tier1.terminology_item (terminology_code) WHERE active;
CREATE INDEX IF NOT EXISTS terminology_item_parent_idx ON tier1.terminology_item (parent_id);
CREATE INDEX IF NOT EXISTS terminology_item_atc_idx ON tier1.terminology_item (atc_code)
  WHERE atc_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS terminology_item_icd10_idx ON tier1.terminology_item (icd10_code)
  WHERE icd10_code IS NOT NULL;

-- array_to_string() is STABLE, not IMMUTABLE — the element type's output
-- function is not guaranteed immutable in general — so it cannot appear in an
-- index expression (Postgres 42P17). Same standard-wrapper trick 0009 used to
-- make unaccent() indexable; here the text[] case is provably safe.
CREATE OR REPLACE FUNCTION public.f_text_array_join(text[], text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT array_to_string($1, $2) $$;

-- Search across BOTH labels and the synonyms, diacritic-insensitively.
--
-- Deviation from the spec, deliberate: §3.7 suggests a `to_tsvector('simple')`
-- GIN index. This repo's established and working search idiom is trigram over
-- public.f_unaccent (0009 for ICD-10, 0029 for lab tests, and the medicines
-- catalogue) — a physician typing "alergie" must hit "alergie", and a patient
-- typing "tensiune" must hit an entry labelled "Tensiune". Trigram also
-- handles the partial/misspelled input a patient portal actually receives,
-- which tsvector lexeme matching does not. Consistency with the search that
-- already works beats consistency with the suggestion.
CREATE INDEX IF NOT EXISTS terminology_item_search_trgm_idx
  ON tier1.terminology_item
  USING GIN (
    public.f_unaccent(
      label_patient || ' ' || label_clinical || ' ' ||
      COALESCE(public.f_text_array_join(synonyms, ' '), '')
    ) public.gin_trgm_ops
  );

-- Practice-added entries — extend the vocabulary WITHOUT forking the list
-- (§5.4). Local by default; a practice may propose an entry for platform
-- promotion. Recurring uncoded terms and frequently proposed entries are the
-- input to platform curation: the library improves from real use, exactly like
-- the medicines formulary.
--
-- ⚠️ practice-scoped, tier1, no FORCE RLS → scope by practice_id in app code.
CREATE TABLE IF NOT EXISTS tier1.practice_terminology_item (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id      UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  terminology_code TEXT NOT NULL REFERENCES tier1.terminology(code) ON DELETE RESTRICT,
  base_item_id     UUID REFERENCES tier1.terminology_item(id) ON DELETE SET NULL, -- NULL = brand new
  code             TEXT NOT NULL,                    -- stable within the practice
  label_patient    TEXT NOT NULL,
  label_clinical   TEXT NOT NULL,
  synonyms         TEXT[] NOT NULL DEFAULT '{}',
  icd10_code       TEXT,
  atc_code         TEXT,
  cim_code         TEXT,
  active           BOOLEAN NOT NULL DEFAULT true,
  promotion_status TEXT NOT NULL DEFAULT 'local'
    CHECK (promotion_status IN ('local', 'proposed', 'promoted')),
  created_by       UUID,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (practice_id, terminology_code, code)
);

CREATE INDEX IF NOT EXISTS practice_terminology_practice_idx
  ON tier1.practice_terminology_item (practice_id, terminology_code) WHERE active;
CREATE INDEX IF NOT EXISTS practice_terminology_promotion_idx
  ON tier1.practice_terminology_item (promotion_status)
  WHERE promotion_status = 'proposed';

-- The "other, specify" escape hatch (§4.4). A free-text entry is stored on the
-- clinical row AND logged here, visibly marked as uncoded in the UI, with an
-- occurrence counter. A recurring uncoded term is the signal to add it to the
-- platform list.
--
-- Never silently discard an uncoded entry, and NEVER auto-map it to a "close
-- enough" code — a wrong mapping of an allergen is a safety event, and the
-- lab subsystem already establishes the house rule that a miss beats a wrong
-- link (src/features/lab/server/match.ts).
CREATE TABLE IF NOT EXISTS tier1.terminology_uncoded (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  terminology_code TEXT NOT NULL REFERENCES tier1.terminology(code) ON DELETE RESTRICT,
  practice_id      UUID REFERENCES tier1.practices(id) ON DELETE CASCADE,
  raw_text         TEXT NOT NULL,
  normalised_text  TEXT NOT NULL,                    -- lowercased + unaccented, for dedupe
  occurrences      INTEGER NOT NULL DEFAULT 1,       -- recurrence → promotion signal
  mapped_item_id   UUID REFERENCES tier1.terminology_item(id) ON DELETE SET NULL,
  status           TEXT NOT NULL DEFAULT 'unmapped'
    CHECK (status IN ('unmapped', 'mapped', 'rejected')),
  first_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (terminology_code, practice_id, normalised_text)
);

CREATE INDEX IF NOT EXISTS terminology_uncoded_triage_idx
  ON tier1.terminology_uncoded (terminology_code, occurrences DESC)
  WHERE status = 'unmapped';

-- ---------------------------------------------------------------------------
-- Seed: the lists themselves (§4.1)
-- ---------------------------------------------------------------------------
-- List metadata only — configuration, not content. The ITEMS are seeded by
-- scripts (derived from the medicines catalogue for allergens, hand-authored
-- for the small internal lists).
--
-- DEVIATION FROM THE SPEC, deliberate: §4.1 lists `specialty` as an eighth
-- terminology. It is NOT created here, because tier1.specialty above is the
-- authoritative table for specialties and carries columns a terminology_item
-- cannot (category, parent_code, is_pediatric, cnas_code, default_template_id).
-- Two sources of truth for the same concept is exactly the divergence class
-- this programme exists to remove. Seven lists, one specialty table.
INSERT INTO tier1.terminology
  (code, name_ro, name_en, coding_system, allows_practice_extension, allows_free_text, patient_facing)
VALUES
  ('allergen',         'Alergeni',                  'Allergens',        'atc',      true,  true,  true),
  ('allergy_reaction', 'Reacții alergice',          'Allergy reactions','internal', false, true,  true),
  ('condition',        'Afecțiuni',                 'Conditions',       'icd10',    true,  true,  true),
  ('family_condition', 'Antecedente heredocolaterale','Family history', 'icd10',    true,  true,  true),
  ('procedure',        'Intervenții și proceduri',  'Procedures',       'internal', true,  true,  true),
  ('risk_factor',      'Factori de risc',           'Risk factors',     'internal', false, true,  true),
  ('immunisation',     'Vaccinări',                 'Immunisations',    'internal', true,  true,  true)
ON CONFLICT (code) DO NOTHING;
