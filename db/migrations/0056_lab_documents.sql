-- 0056: tier2.lab_documents — scanned/photographed lab reports (PDF or
-- image) attached to a patient's record from the Analize tab.
--
-- METADATA ONLY: the bytes live in the private `lab-documents` Supabase
-- bucket under {practiceId}/{patientId}/{documentId}.{ext} — the same
-- pattern as form uploads (TASK-021) and visit audio, where the path prefix
-- doubles as the tenancy check. This row is what RLS guards: no metadata row
-- visible ⇒ no way to reach the blob, because the serving route resolves the
-- storage path exclusively through this table under the caller's context.
--
-- RLS mirrors tier2.lab_results (0042) verbatim — a lab document IS a lab
-- result in file form, so the two must never have different visibility.
-- Run as `postgres`.

CREATE TABLE tier2.lab_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  patient_id UUID NOT NULL REFERENCES tier2.patients(id),
  physician_id UUID NOT NULL,               -- uploading (treating) physician
  file_name VARCHAR(255) NOT NULL,          -- original name, display only
  content_type VARCHAR(60) NOT NULL,        -- from magic bytes, never client
  byte_size INTEGER NOT NULL,
  storage_path TEXT NOT NULL,               -- {practiceId}/{patientId}/{id}.{ext}
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX lab_documents_patient_idx
  ON tier2.lab_documents (patient_id, created_at DESC);

CREATE TRIGGER lab_documents_set_updated_at
  BEFORE UPDATE ON tier2.lab_documents
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.lab_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.lab_documents FORCE ROW LEVEL SECURITY;

CREATE POLICY lab_documents_select_own ON tier2.lab_documents
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

CREATE POLICY lab_documents_insert_own ON tier2.lab_documents
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

GRANT SELECT, INSERT ON tier2.lab_documents TO tier2_worker;
