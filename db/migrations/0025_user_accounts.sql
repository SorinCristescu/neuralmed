-- 0025: user_accounts — the non-medical account directory.
-- Serves the Platform HQ "Utilizatori" view AND is the seed of the patient
-- medical-history portability initiative (B). tier1, NO PHI: holds only
-- name/email/phone/status — NEVER CNP, DOB, or any clinical data (those stay
-- in tier2 under FORCE RLS). patient_ref is an OPAQUE tier2.patients.id with
-- NO cross-schema FK — the exact pattern of tier1.appointments.patient_ref —
-- so tier1 never depends on the PHI schema.
-- Run as `postgres` (0001 default privileges grant tier1_worker CRUD).

CREATE TABLE tier1.user_accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id   TEXT UNIQUE,                      -- set when the person has portal auth
  patient_ref     UUID,                             -- opaque tier2.patients.id; no cross-schema FK
  full_name       VARCHAR(255) NOT NULL,
  email           VARCHAR(255),
  phone           VARCHAR(32),
  status          VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','invited','suspended','deactivated')),
  contact_consent BOOLEAN NOT NULL DEFAULT false,   -- non-medical (marketing/contact) consent only
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX user_accounts_status_idx ON tier1.user_accounts (status);
-- One account per linked patient; multiple unlinked accounts (NULL) are fine.
CREATE UNIQUE INDEX user_accounts_patient_ref_idx
  ON tier1.user_accounts (patient_ref) WHERE patient_ref IS NOT NULL;

CREATE TRIGGER user_accounts_set_updated_at
  BEFORE UPDATE ON tier1.user_accounts
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
