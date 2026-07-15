-- 0024: platform_staff — NeuralMed's own staff for the Platform HQ control-plane.
-- NON-PHI, tier1. platform_role is marketer/sales/financial; the superAdmin is
-- env-only (SUPERADMIN_CLERK_IDS), NEVER a DB role value and not grantable
-- in-app — same posture as the medicines operator allowlist.
-- Run as `postgres` (0001 default privileges grant tier1_worker CRUD on new
-- tier1 tables; tier2_worker/audit_writer get nothing here).

CREATE TABLE tier1.platform_staff (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id  TEXT UNIQUE,                       -- NULL until an invite is accepted / first sign-in binds it
  email          VARCHAR(255) NOT NULL UNIQUE,      -- invite key + display; lowercased at the app boundary
  platform_role  VARCHAR(20) NOT NULL
    CHECK (platform_role IN ('marketer','sales','financial')),
  status         VARCHAR(15) NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited','active','suspended')),
  invited_by     TEXT,                              -- clerk_user_id of the superAdmin who invited
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX platform_staff_role_idx ON tier1.platform_staff (platform_role);

CREATE TRIGGER platform_staff_set_updated_at
  BEFORE UPDATE ON tier1.platform_staff
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
