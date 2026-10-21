-- 0093_demo_access.sql
-- Prospect access to the demo app (docs/plans/demo-lansare-si-linkuri.md).
-- One row per access issued from Baze de date → Cereri demo. The e-mailed
-- link is <app>/demo/acces/<id>.<hmac(id)>: nothing secret is stored, so the
-- same link can be re-sent, and revoking is a column update.
--
-- An access is OPEN while revoked_at IS NULL and expires_at > now(). At most
-- one open access per e-mail is enforced by the issuing code under an
-- advisory lock (expiry cannot sit in a partial index). cleaned_at marks
-- that the Clerk side was undone after expiry or revocation (the user we
-- created is deleted, or the demo metadata is removed from one we found).
-- Tier1: B2B prospect contact data, no PHI.

CREATE TABLE tier1.demo_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL,                  -- lower-cased
  request_id UUID REFERENCES tier1.demo_requests(id) ON DELETE SET NULL,
  practice_name VARCHAR(255) NOT NULL,
  contact_name VARCHAR(160) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  -- Set on the first click: the Clerk user the link signs in, and whether
  -- we created it (then it is deleted on expiry) or found it by e-mail.
  clerk_user_id VARCHAR(64),
  clerk_user_owned BOOLEAN NOT NULL DEFAULT false,
  cleaned_at TIMESTAMPTZ,
  sent_count INTEGER NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ,
  first_used_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX demo_access_email_idx ON tier1.demo_access (email, created_at DESC);
CREATE INDEX demo_access_sweep_idx ON tier1.demo_access (expires_at) WHERE cleaned_at IS NULL;
