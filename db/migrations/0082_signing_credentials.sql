-- 0082_signing_credentials.sql
--
-- Registry of qualified certificates a practice uses (docs/brief-digital-
-- signature-en.md §4, corrected by the 2026 PIAS research in the signing plan).
--
-- One qualified certificate per physician does three jobs at CNAS: mutual-TLS
-- client auth to SIUI/SIPE, the CMS signature on e-prescriptions, and the CMS
-- signature on monthly reports. The same certificate can also sign PDFs
-- (PAdES). So a row is the CERTIFICATE, and `purposes` says what it is
-- registered for — not one row per use.
--
-- ⚠️ THIS TABLE NEVER HOLDS KEY MATERIAL. No private key, PIN, password or
-- PKCS#12 blob, ever (brief §6.1). Keys stay on the physician's token or at the
-- trust service provider. tests/unit/signing-credential-schema.test.ts fails if
-- a column name here starts to look like a secret.
--
-- tier1: a certificate identifies a physician and a practice (CUI), not a
-- patient. Scoped by practice_id in application code, like every tier1 table.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier1.signing_credential (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id           UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  -- NULL = a practice-level credential (e.g. the legal representative's
  -- certificate used only for reporting).
  member_id             UUID REFERENCES tier1.members(id) ON DELETE SET NULL,
  purposes              TEXT[] NOT NULL DEFAULT '{}'::text[],
  provider              VARCHAR(20) NOT NULL
    CHECK (provider IN ('certsign','digisign','transsped','alfasign','certdigital','sts','other','manual')),
  -- agent     = certificate on a token / vTOKEN, used through the local agent
  -- cloud_csc = remote signing at the provider (PDFs only)
  -- manual    = printed + handwritten signature; no certificate involved
  credential_type       VARCHAR(10) NOT NULL
    CHECK (credential_type IN ('agent','cloud_csc','manual')),
  external_credential_id TEXT,
  thumbprint_sha256     VARCHAR(64),
  certificate_serial    TEXT,
  certificate_subject   TEXT,
  issuer                TEXT,
  valid_from            DATE,
  valid_to              DATE,
  -- {"test": {"status": "registered", "at": "..."}, "prod": {...}}
  cnas_registration     JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Set once the physician proved they hold the key (signed a nonce on it).
  proven_at             TIMESTAMPTZ,
  -- Renewal adds a new row pointing at the old one; history is never rewritten.
  supersedes_id         UUID REFERENCES tier1.signing_credential(id),
  status                VARCHAR(10) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','expiring','expired','revoked')),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT signing_credential_purposes_known CHECK (
    purposes <@ ARRAY['cnas_tls','cnas_cms','pades']::text[]
  ),
  -- A real certificate is identified by its thumbprint; only the manual
  -- placeholder has none.
  CONSTRAINT signing_credential_thumbprint_unless_manual CHECK (
    credential_type = 'manual' OR thumbprint_sha256 IS NOT NULL
  ),
  CONSTRAINT signing_credential_validity_ordered CHECK (
    valid_from IS NULL OR valid_to IS NULL OR valid_to >= valid_from
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS signing_credential_thumbprint_uq
  ON tier1.signing_credential (practice_id, thumbprint_sha256)
  WHERE thumbprint_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS signing_credential_active_idx
  ON tier1.signing_credential (practice_id, member_id)
  WHERE status IN ('active','expiring');

DROP TRIGGER IF EXISTS signing_credential_set_updated_at ON tier1.signing_credential;
CREATE TRIGGER signing_credential_set_updated_at
  BEFORE UPDATE ON tier1.signing_credential
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

COMMENT ON TABLE tier1.signing_credential IS
  'Qualified certificates registered by a practice. Metadata only — never key material, PINs or passwords.';
