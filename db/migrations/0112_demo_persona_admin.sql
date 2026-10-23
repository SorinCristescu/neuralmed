-- 0112 — a fifth demo persona: «admin», the Administrator fără rol clinic
-- (#19). The owner who also runs the front desk: schedules and manages the
-- cabinet, never reads Date clinice (#4, #6). The demo seeds the member row
-- (src/lib/demo/personas.ts); this only widens the CHECK from 0086.
--
-- Run as `postgres`.

ALTER TABLE tier1.members DROP CONSTRAINT IF EXISTS members_demo_persona_check;
ALTER TABLE tier1.members ADD CONSTRAINT members_demo_persona_check
  CHECK (demo_persona IS NULL OR demo_persona IN ('owner','doctor','assistant','reception','admin'));
