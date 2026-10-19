-- 0083_document_signatures.sql
--
-- Signatures on issued documents (docs/brief-digital-signature-en.md §4–§6).
--
-- Every issued document now gets a signature record, including the ones signed
-- by hand on paper (signature_level = 'NONE', the v0 path that stays valid
-- forever). That way adding qualified signing later is an extension: the rows,
-- the columns and the state-machine rule already exist, and nothing issued
-- before has to be retrofitted.
--
-- The parafă is SNAPSHOTTED here and on the clinical rows (brief §6.5): a
-- physician changing their profile next year must not change what an issued
-- document says about who took responsibility for it.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- tier2.document_signature — one row per signed artefact, immutable
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.document_signature (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id          UUID NOT NULL,
  patient_id           UUID NOT NULL REFERENCES tier2.patients(id),
  -- What was signed. document_id is the tier2.lab_documents row of the
  -- archived artefact for PDFs; later kinds (cnas_prescription, cnas_report)
  -- point at their own tables.
  document_kind        VARCHAR(30) NOT NULL CHECK (document_kind IN (
    'issued_document','referral','medical_certificate','prescription',
    'cnas_prescription','cnas_report'
  )),
  document_id          UUID NOT NULL,
  signer_member_id     UUID NOT NULL,
  signer_parafa        VARCHAR(32) NOT NULL,
  -- tier1.signing_credential id. Not a foreign key: tier2 never references
  -- tier1 (the two schemas are isolated by role, 0001).
  credential_id        UUID,
  signature_level      VARCHAR(4) NOT NULL CHECK (signature_level IN ('NONE','AES','QES','SEAL')),
  signature_format     VARCHAR(5) CHECK (signature_format IN ('PAdES','XAdES','CAdES','CMS')),
  unsigned_hash        VARCHAR(64) NOT NULL,
  signed_hash          VARCHAR(64),
  signed_path          TEXT,
  timestamp_authority  TEXT,
  signed_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  provider_reference   TEXT,
  verification_status  VARCHAR(10) CHECK (verification_status IN ('valid','invalid','unverified','expired')),
  verified_at          TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- A cryptographic signature always has a format and a signed artefact; the
  -- handwritten path has neither.
  CONSTRAINT document_signature_level_shape CHECK (
    (signature_level = 'NONE' AND signature_format IS NULL AND signed_hash IS NULL)
    OR (signature_level <> 'NONE' AND signature_format IS NOT NULL AND signed_hash IS NOT NULL)
  ),
  CONSTRAINT document_signature_unique UNIQUE (document_kind, document_id, unsigned_hash)
);

CREATE INDEX IF NOT EXISTS document_signature_document_idx
  ON tier2.document_signature (document_kind, document_id);
CREATE INDEX IF NOT EXISTS document_signature_signer_idx
  ON tier2.document_signature (practice_id, signer_member_id, signed_at DESC);

-- Immutable (brief §6.3). Corrections are a new document with a new signature.
DROP TRIGGER IF EXISTS document_signature_immutable ON tier2.document_signature;
CREATE TRIGGER document_signature_immutable
  BEFORE UPDATE OR DELETE ON tier2.document_signature
  FOR EACH ROW EXECUTE FUNCTION tier2.forbid_record_mutation();

ALTER TABLE tier2.document_signature ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.document_signature FORCE  ROW LEVEL SECURITY;

-- Same visibility as the documents themselves: the signing physician's own.
DROP POLICY IF EXISTS document_signature_select_own ON tier2.document_signature;
CREATE POLICY document_signature_select_own ON tier2.document_signature
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND signer_member_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

-- Signing is always physician-initiated (brief §6.6): only the signer inserts.
DROP POLICY IF EXISTS document_signature_insert_own ON tier2.document_signature;
CREATE POLICY document_signature_insert_own ON tier2.document_signature
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND signer_member_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

REVOKE UPDATE, DELETE ON tier2.document_signature FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.document_signature TO tier2_worker;

-- ---------------------------------------------------------------------------
-- tier2.signing_attempt — every attempt, including failures (brief §6.7)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.signing_attempt (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id    UUID NOT NULL,
  physician_id   UUID NOT NULL,
  signature_id   UUID REFERENCES tier2.document_signature(id),
  document_kind  VARCHAR(30) NOT NULL,
  document_id    UUID NOT NULL,
  -- Which local agent performed it (0084); NULL for manual and cloud signing.
  device_id      UUID,
  outcome        VARCHAR(15) NOT NULL CHECK (outcome IN (
    'signed','declined','auth_failed','provider_error','timeout'
  )),
  error_detail   TEXT,
  started_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS signing_attempt_document_idx
  ON tier2.signing_attempt (document_kind, document_id);

DROP TRIGGER IF EXISTS signing_attempt_immutable ON tier2.signing_attempt;
CREATE TRIGGER signing_attempt_immutable
  BEFORE UPDATE OR DELETE ON tier2.signing_attempt
  FOR EACH ROW EXECUTE FUNCTION tier2.forbid_record_mutation();

ALTER TABLE tier2.signing_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.signing_attempt FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS signing_attempt_select_own ON tier2.signing_attempt;
CREATE POLICY signing_attempt_select_own ON tier2.signing_attempt
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

DROP POLICY IF EXISTS signing_attempt_insert_own ON tier2.signing_attempt;
CREATE POLICY signing_attempt_insert_own ON tier2.signing_attempt
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

REVOKE UPDATE, DELETE ON tier2.signing_attempt FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.signing_attempt TO tier2_worker;

-- ---------------------------------------------------------------------------
-- Links from the clinical rows
-- ---------------------------------------------------------------------------

-- The archived artefact knows its signature.
ALTER TABLE tier2.lab_documents
  ADD COLUMN IF NOT EXISTS signature_id UUID REFERENCES tier2.document_signature(id);

-- Referrals and certificates: whether this document needs a cryptographic
-- signature, which one it got, and the parafă frozen at confirmation.
ALTER TABLE tier2.referral_letters
  ADD COLUMN IF NOT EXISTS signature_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS signature_id UUID REFERENCES tier2.document_signature(id),
  ADD COLUMN IF NOT EXISTS signer_parafa VARCHAR(32);
ALTER TABLE tier2.medical_certificate
  ADD COLUMN IF NOT EXISTS signature_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS signature_id UUID REFERENCES tier2.document_signature(id),
  ADD COLUMN IF NOT EXISTS signer_parafa VARCHAR(32);

-- Brief §6.4: a document that requires a signature cannot be issued without
-- one. Enforced here, not in the UI.
ALTER TABLE tier2.referral_letters DROP CONSTRAINT IF EXISTS referral_letters_signed_if_required;
ALTER TABLE tier2.referral_letters ADD CONSTRAINT referral_letters_signed_if_required
  CHECK (status <> 'issued' OR NOT signature_required OR signature_id IS NOT NULL);
ALTER TABLE tier2.medical_certificate DROP CONSTRAINT IF EXISTS medical_certificate_signed_if_required;
ALTER TABLE tier2.medical_certificate ADD CONSTRAINT medical_certificate_signed_if_required
  CHECK (status <> 'issued' OR NOT signature_required OR signature_id IS NOT NULL);

-- Prescriptions are immutable rows (0013), so the parafă is written on insert.
-- Adding a nullable column does not touch existing rows' values; older
-- prescriptions keep NULL and readers fall back to the profile.
ALTER TABLE tier2.prescriptions
  ADD COLUMN IF NOT EXISTS signer_parafa VARCHAR(32);
