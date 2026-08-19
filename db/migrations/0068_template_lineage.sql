-- 0068_template_lineage.sql
--
-- W8 / spec Phase H: the platform library and practice forking.
-- Spec: docs/patient-record-implementation-en.md §3.8 (:585-607), §5 (:746-794),
-- Phase H gate (:1154). Resolves audit finding X-1.
--
-- ── WHY THERE IS NO `scope` COLUMN ─────────────────────────────────────────
-- §3.8 adds `scope text ('platform'|'practice')` to a single form_template
-- table. This codebase already has TWO tables — tier1.platform_form_templates
-- (0041) and tier1.form_templates — and keeping them separate is a STRONGER
-- expression of the same rule, not a deviation from it:
--
--   with a scope column, "a practice may not edit a platform template" is a
--   predicate every query must remember. One missing `AND scope = 'practice'`
--   in one WHERE clause and a practice edits the library for everyone.
--
--   with two tables, a practice-scoped query CANNOT name a platform row. The
--   rule is enforced by which table the statement mentions.
--
-- So `scope` is derivable (which table the row is in) and is deliberately not
-- stored. Everything else from §3.8 IS added below.
--
-- ── WHY LINEAGE IS KEYED BY STARTER KEY, NOT BY UUID ───────────────────────
-- §3.8 makes source_template_id a uuid FK. That cannot work here, and the
-- reason is a duality that predates W8: resolveStarter() resolves a starter
-- from EITHER a tier1.platform_form_templates row OR a code constant in
-- features/forms/starters (formTemplates.ts:148-163). A practice that forks
-- `cardiologie_clinical_note` before an operator has ever opened the platform
-- editor is forking something with no uuid at all.
--
-- The stable identity across both is the KEY. It is what resolveStarter takes,
-- what the kill-switch matches on, and what survives an operator later
-- materialising the code constant into a row. So lineage records
-- `source_starter_key`, and a fork from a code starter is as traceable as a
-- fork from a database row.
--
-- ── R4: THE SAFETY PROPERTY THIS MIGRATION MUST NOT DESTROY ────────────────
-- implementation-plan.md §6 R4: "W8 removes a safety property. Snapshot-on-copy
-- currently makes it IMPOSSIBLE for a platform edit to disturb a practice's
-- active form. Preserve that for everything except the two mandated auto-merge
-- categories."
--
-- Nothing here changes how a practice's schema is stored: createFromStarter
-- still SNAPSHOTS the schema into tier1.form_template_versions, and that row is
-- sealed on publish by the FR-004 immutability trigger. This migration adds
-- only the ability to KNOW that an upstream version moved. Merging remains an
-- explicit act, with exactly two exceptions (§5.5), and both of those are
-- recorded per platform version rather than assumed.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- tier1.platform_form_templates — versioning, so a fork can be "behind"
-- ---------------------------------------------------------------------------
ALTER TABLE tier1.platform_form_templates
  -- Bumped on every save. A practice fork stores the version it copied, so
  -- "is this fork stale" is an integer comparison rather than a schema diff.
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  -- 🔴 §5.5's FIRST auto-merge category, recorded PER VERSION rather than
  -- inferred. "A legally mandated consent-text update" is a claim about the
  -- world that only a human can make — no diff of two schemas can tell a
  -- mandated wording change from an editorial one. The operator marks it when
  -- they save; the merge engine trusts nothing else.
  ADD COLUMN IF NOT EXISTS mandated_change BOOLEAN NOT NULL DEFAULT false,
  -- What changed, for the practice to read before choosing. Free text: the
  -- alternative is a generated diff, which tells a physician which JSON keys
  -- moved and not why they should care.
  ADD COLUMN IF NOT EXISTS change_note TEXT;

-- ---------------------------------------------------------------------------
-- tier1.form_templates — the fork's side of the relationship (§3.8)
-- ---------------------------------------------------------------------------
ALTER TABLE tier1.form_templates
  -- See the header: the KEY, not a uuid.
  ADD COLUMN IF NOT EXISTS source_starter_key TEXT,
  ADD COLUMN IF NOT EXISTS source_version     INTEGER,
  -- 🔴 The inherited core (§5.3). A fork may not remove or retype a field
  -- whose key is listed here.
  --
  -- ⚠️ DERIVED AT FORK TIME, NOT HAND-MAINTAINED. The core is exactly the
  -- fields §5.3's two "may not" bullets protect: those carrying a safetyType
  -- (an icd10 field must not become text; a medication field must not lose
  -- per-line confirmation) and those marked legalCore (vetted consent
  -- wording). deriveLockedKeys() computes it from the starter schema, so a new
  -- platform template cannot ship with an empty lock list by omission.
  ADD COLUMN IF NOT EXISTS locked_field_keys  TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS form_templates_source_idx
  ON tier1.form_templates (source_starter_key)
  WHERE source_starter_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- tier1.document_template — the same three, for document bodies (§3.8)
-- ---------------------------------------------------------------------------
ALTER TABLE tier1.document_template
  ADD COLUMN IF NOT EXISTS source_template_id UUID REFERENCES tier1.document_template(id),
  ADD COLUMN IF NOT EXISTS source_version     INTEGER,
  -- The document analogue of locked_field_keys. Empty for free-form documents;
  -- for a statutory form the whole body is locked, which is why
  -- is_official_form (0067) is checked FIRST by issueGuard and this array is
  -- never consulted for one.
  ADD COLUMN IF NOT EXISTS locked_sections    TEXT[] NOT NULL DEFAULT '{}';

-- ---------------------------------------------------------------------------
-- tier1.template_lineage — upstream change tracking (§3.8 :601-607)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier1.template_lineage (
  practice_template_id  UUID PRIMARY KEY
    REFERENCES tier1.form_templates(id) ON DELETE CASCADE,
  -- The platform artefact this was forked from. A key, per the header.
  source_starter_key    TEXT NOT NULL,
  forked_from_version   INTEGER NOT NULL,
  forked_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- The latest platform version the practice has ACKNOWLEDGED — merged, or
  -- explicitly chosen to stay behind. NULL means "never looked".
  --
  -- ⚠️ Acknowledged, not merged. §5.5: "Everything else is the practice's
  -- choice. Never silently rewrite a practice's active template." A practice
  -- that reads what changed and decides to stay on its own version has
  -- answered the question, and must not be asked again until the NEXT
  -- upstream version.
  upstream_version_seen INTEGER,

  -- What the practice added on top of the fork, for merge display.
  divergence            JSONB,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS template_lineage_source_idx
  ON tier1.template_lineage (source_starter_key);

DROP TRIGGER IF EXISTS template_lineage_set_updated_at ON tier1.template_lineage;
CREATE TRIGGER template_lineage_set_updated_at
  BEFORE UPDATE ON tier1.template_lineage
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- ---------------------------------------------------------------------------
-- The merge log — every automatic merge is recorded, because it was automatic
-- ---------------------------------------------------------------------------
-- ⚠️ THIS TABLE EXISTS BECAUSE OF §5.5's TWO EXCEPTIONS. An automatic merge is
-- the ONLY thing in the product that rewrites a practice's active template
-- without asking. That is justified for a legally mandated consent text and a
-- safety-type correction — and precisely because it is justified, it must be
-- visible afterwards. A practice must be able to see that their form changed,
-- when, on whose authority, and what it said before.
--
-- Without this, "we changed your consent form without telling you" and "your
-- consent form was never changed" are the same observable state.
CREATE TABLE IF NOT EXISTS tier1.template_merge_log (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_template_id UUID NOT NULL REFERENCES tier1.form_templates(id) ON DELETE CASCADE,
  practice_id          UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  source_starter_key   TEXT NOT NULL,
  from_version         INTEGER,
  to_version           INTEGER NOT NULL,
  -- Which of §5.5's two exceptions authorised this.
  reason               TEXT NOT NULL
    CHECK (reason IN ('mandated_consent', 'safety_type_correction')),
  -- The schema as it stood BEFORE the merge. A practice asking "what did our
  -- form say last month" must get an answer, and the version rows alone would
  -- not give one for a schema replaced in place.
  previous_schema      JSONB NOT NULL,
  change_note          TEXT,
  merged_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS template_merge_log_practice_idx
  ON tier1.template_merge_log (practice_id, merged_at DESC);
