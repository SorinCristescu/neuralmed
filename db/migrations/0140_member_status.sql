-- 0140: member status and temporary admin (ticket #178, 7.12).
--
-- status: a suspended member can no longer enter the cabinet (the app
-- refuses their practice context) and cannot be picked for NEW bookings;
-- their existing appointments and records stay. suspended_at records when.
-- admin_until: an admin grant that lapses at that instant; NULL means a
-- permanent admin. The app treats a lapsed grant as no admin at once; a
-- nightly job clears is_admin and the Clerk role.
-- Additive and idempotent. Run as `postgres`.

ALTER TABLE tier1.members
  ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS admin_until TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'members_status_check') THEN
    ALTER TABLE tier1.members
      ADD CONSTRAINT members_status_check CHECK (status IN ('active', 'suspended'));
  END IF;
END $$;

-- The nightly expiry sweep reads only the temporary grants.
CREATE INDEX IF NOT EXISTS members_admin_until_idx
  ON tier1.members (admin_until) WHERE admin_until IS NOT NULL;
