-- 0084_agent_devices.sql
--
-- The NeuralMed agent: a small program on a clinic workstation that holds the
-- only path to a physician's qualified certificate (docs/cnas-agent-protocol.md).
--
-- tier1, all of it: a workstation, its public key, the certificates plugged
-- into it and the jobs sent to it carry no patient data in P1. Later job kinds
-- that carry PHI (cms_sign over a prescription, cnas_soap) keep their payload
-- in tier2 (cnas_submission, 0085) and put only an opaque reference here.
--
-- ⚠️ NO SECRETS. The device's identity is an Ed25519 PUBLIC key; its private
-- half never leaves the workstation. Pairing codes are stored as SHA-256 only.
-- Certificates are public X.509 data. tests/unit/signing-credential-schema
-- .test.ts checks these column names too.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier1.agent_device (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  platform        VARCHAR(10) NOT NULL CHECK (platform IN ('windows','darwin','linux')),
  -- Raw 32-byte Ed25519 public key, base64. Unique: one key, one device.
  public_key      TEXT NOT NULL UNIQUE,
  agent_version   VARCHAR(32),
  status          VARCHAR(10) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','revoked')),
  paired_by       UUID REFERENCES tier1.members(id) ON DELETE SET NULL,
  revoked_by      UUID REFERENCES tier1.members(id) ON DELETE SET NULL,
  revoked_at      TIMESTAMPTZ,
  last_seen_at    TIMESTAMPTZ,
  -- Presence as last reported by the hub; a hint for the UI, not an authority.
  online          BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT agent_device_revocation_shape CHECK (
    (status = 'revoked') = (revoked_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS agent_device_practice_idx
  ON tier1.agent_device (practice_id) WHERE status = 'active';

DROP TRIGGER IF EXISTS agent_device_set_updated_at ON tier1.agent_device;
CREATE TRIGGER agent_device_set_updated_at
  BEFORE UPDATE ON tier1.agent_device
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- One-time pairing codes. 8 characters, 10 minutes, single use, hashed.
CREATE TABLE IF NOT EXISTS tier1.agent_pairing_code (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  code_hash       CHAR(64) NOT NULL UNIQUE,
  created_by      UUID REFERENCES tier1.members(id) ON DELETE SET NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  device_id       UUID REFERENCES tier1.agent_device(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT agent_pairing_code_use_shape CHECK (
    (used_at IS NULL) = (device_id IS NULL)
  )
);

-- What each workstation can see right now. Replaced wholesale on every
-- inventory report; a certificate that disappears from the token disappears
-- here. A physician's claim on a certificate lives in signing_credential, not
-- here, so a re-inventory never loses it.
CREATE TABLE IF NOT EXISTS tier1.agent_device_certificate (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id           UUID NOT NULL REFERENCES tier1.agent_device(id) ON DELETE CASCADE,
  practice_id         UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  thumbprint_sha256   CHAR(64) NOT NULL,
  certificate_der     TEXT NOT NULL,
  subject             TEXT NOT NULL,
  subject_cn          TEXT,
  issuer              TEXT NOT NULL,
  issuer_cn           TEXT,
  serial              TEXT NOT NULL,
  valid_from          TIMESTAMPTZ NOT NULL,
  valid_to            TIMESTAMPTZ NOT NULL,
  source              VARCHAR(10) NOT NULL CHECK (source IN ('pkcs11','cng','keychain','file')),
  token_label         TEXT,
  seen_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (device_id, thumbprint_sha256)
);

CREATE INDEX IF NOT EXISTS agent_device_certificate_practice_idx
  ON tier1.agent_device_certificate (practice_id, thumbprint_sha256);

-- Jobs sent to an agent. The App writes the row, dispatches through the hub,
-- and the hub's callback completes it. Status only moves forward.
CREATE TABLE IF NOT EXISTS tier1.agent_job (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  device_id       UUID NOT NULL REFERENCES tier1.agent_device(id) ON DELETE CASCADE,
  requested_by    UUID REFERENCES tier1.members(id) ON DELETE SET NULL,
  kind            VARCHAR(20) NOT NULL CHECK (kind IN ('inventory','prove')),
  -- Non-PHI by construction in P1 (a thumbprint, a challenge, names). PHI-
  -- bearing kinds will reference a tier2 row instead.
  payload         JSONB NOT NULL DEFAULT '{}'::jsonb,
  status          VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','dispatched','succeeded','failed','expired')),
  result          JSONB,
  error_code      VARCHAR(32),
  expires_at      TIMESTAMPTZ NOT NULL,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT agent_job_completion_shape CHECK (
    (status IN ('succeeded','failed','expired')) = (completed_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS agent_job_device_idx
  ON tier1.agent_job (device_id, created_at DESC);

DROP TRIGGER IF EXISTS agent_job_set_updated_at ON tier1.agent_job;
CREATE TRIGGER agent_job_set_updated_at
  BEFORE UPDATE ON tier1.agent_job
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- A finished job is history: it never reopens and its result never changes.
CREATE OR REPLACE FUNCTION tier1.agent_job_forward_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('succeeded','failed','expired') THEN
    RAISE EXCEPTION 'agent_job % is already %', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'dispatched' AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'agent_job % cannot go back to pending', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS agent_job_forward_only ON tier1.agent_job;
CREATE TRIGGER agent_job_forward_only
  BEFORE UPDATE ON tier1.agent_job
  FOR EACH ROW EXECUTE FUNCTION tier1.agent_job_forward_only();

-- A proven credential remembers which workstation proved it, so the signing
-- path (P3) knows where to send the job.
ALTER TABLE tier1.signing_credential
  ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES tier1.agent_device(id) ON DELETE SET NULL;

COMMENT ON TABLE tier1.agent_device IS
  'Paired NeuralMed agent workstations. Holds the device PUBLIC key only.';
COMMENT ON TABLE tier1.agent_pairing_code IS
  'One-time workstation pairing codes, SHA-256 only, 10-minute expiry.';
