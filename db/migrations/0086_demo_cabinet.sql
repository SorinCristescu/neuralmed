-- 0086_demo_cabinet.sql
--
-- Demo cabinets (docs/plans/cabinet-demo.md). They exist only in the demo
-- deployment's own database (DEMO_MODE=1). In production these columns stay
-- NULL forever; the migration is applied to both databases so the schemas
-- never diverge.
--
-- demo_owner     who the cabinet belongs to: 'org:<clerk org id>',
--                'staff:<clerk user id>' or 'prospect:<clerk user id>'.
--                A retired cabinet (after "Resetează acum") gets
--                'retired:<uuid>' and is swept by the nightly reset.
-- demo_seeded_at when the blueprint finished seeding; NULL while seeding.
-- demo_seed_claimed_at  the claim taken by the request that seeds it, so two
--                concurrent first visits never seed twice.
--
-- members.demo_persona marks the four demo personas the visitor acts as.
--
-- Run as `postgres`.

ALTER TABLE tier1.practices
  ADD COLUMN IF NOT EXISTS demo_owner TEXT,
  ADD COLUMN IF NOT EXISTS demo_seed_version INTEGER,
  ADD COLUMN IF NOT EXISTS demo_seed_claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS demo_seeded_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS practices_demo_owner_uq
  ON tier1.practices (demo_owner) WHERE demo_owner IS NOT NULL;

ALTER TABLE tier1.members
  ADD COLUMN IF NOT EXISTS demo_persona VARCHAR(12);

ALTER TABLE tier1.members DROP CONSTRAINT IF EXISTS members_demo_persona_check;
ALTER TABLE tier1.members ADD CONSTRAINT members_demo_persona_check
  CHECK (demo_persona IS NULL OR demo_persona IN ('owner','doctor','assistant','reception'));

-- The CNAS simulator answers demo cabinets in-process (no clinic program).
ALTER TABLE tier2.cnas_submission DROP CONSTRAINT IF EXISTS cnas_submission_environment_check;
ALTER TABLE tier2.cnas_submission ADD CONSTRAINT cnas_submission_environment_check
  CHECK (environment IN ('test','prod','demo'));
