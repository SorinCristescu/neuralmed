-- 0080_medical_document_forms.sql
--
-- Medical documents become FORMS. Until now a document (scrisoare medicală,
-- adeverință, …) was a {{placeholder}} text body filled with a key:value dump
-- of the confirmed note. A document is now a FormSchema of its own kind —
-- authored in the same builder, curated on the platform and forked by
-- practices with the same lineage as notes and consents, and (next step)
-- prefilled from the consultation transcript with the same per-field review.
--
-- 1. 'medical_document' joins the template kinds, on both the practice table
--    and the platform library. It is NOT admin_doc: admin_doc is paperwork
--    sent to PATIENTS to fill; a medical document is issued BY the physician.
--
-- 2. tier2.visit_document holds one document's values for one consultation:
--    what the physician filled (and, from the next step, what the AI drafted),
--    and — once issued — the archived PDF it produced. The values are kept,
--    not only the PDF, so a document can be re-rendered, audited, and later
--    reused (a continuation sick leave starts from the previous one).
--
-- Run as `postgres`.

ALTER TABLE tier1.form_templates DROP CONSTRAINT IF EXISTS form_templates_kind_check;
ALTER TABLE tier1.form_templates ADD CONSTRAINT form_templates_kind_check
  CHECK (kind IN ('clinical_note','previsit_intake','followup','consent','admin_doc','medical_document'));

ALTER TABLE tier1.platform_form_templates DROP CONSTRAINT IF EXISTS platform_form_templates_kind_check;
ALTER TABLE tier1.platform_form_templates ADD CONSTRAINT platform_form_templates_kind_check
  CHECK (kind IN ('clinical_note','previsit_intake','followup','consent','admin_doc','medical_document'));

CREATE TABLE IF NOT EXISTS tier2.visit_document (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id               UUID NOT NULL,
  patient_id                UUID NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  physician_id              UUID NOT NULL,
  -- NULL for a document issued outside a consultation.
  visit_id                  UUID REFERENCES tier2.visits(id) ON DELETE SET NULL,
  -- The catalogue kind (features/documents/catalogue.ts), e.g. medical_letter.
  document_kind             VARCHAR(40) NOT NULL,
  -- The exact published form version the values were filled against.
  form_template_version_id  UUID NOT NULL,
  "values"                  JSONB NOT NULL DEFAULT '{}'::jsonb,
  source                    VARCHAR(10) NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'ai')),
  status                    VARCHAR(12) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'issued', 'dismissed')),
  -- tier2.lab_documents row of the archived PDF (kind issued_document).
  issued_document_id        UUID,
  issued_at                 TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT visit_document_issued_is_complete CHECK (
    status <> 'issued' OR (issued_document_id IS NOT NULL AND issued_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS visit_document_visit_idx
  ON tier2.visit_document (visit_id);
CREATE INDEX IF NOT EXISTS visit_document_patient_idx
  ON tier2.visit_document (patient_id, created_at DESC);

DROP TRIGGER IF EXISTS visit_document_set_updated_at ON tier2.visit_document;
CREATE TRIGGER visit_document_set_updated_at
  BEFORE UPDATE ON tier2.visit_document
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

-- RLS mirrors tier2.medical_certificate (0067): a document is the issuing
-- physician's signed clinical artefact.
ALTER TABLE tier2.visit_document ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.visit_document FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS visit_document_select_own ON tier2.visit_document;
CREATE POLICY visit_document_select_own ON tier2.visit_document
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

DROP POLICY IF EXISTS visit_document_insert_own ON tier2.visit_document;
CREATE POLICY visit_document_insert_own ON tier2.visit_document
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS visit_document_update_own ON tier2.visit_document;
CREATE POLICY visit_document_update_own ON tier2.visit_document
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

GRANT SELECT, INSERT, UPDATE ON tier2.visit_document TO tier2_worker;
