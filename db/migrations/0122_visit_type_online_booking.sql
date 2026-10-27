-- 0122: «Se poate programa online» on a visit type (ticket #87, spec #66).
--
-- The patient portal offers a new Programare only for the visit types the
-- Cabinet allows online (Organizație › Recepție › Programare online). Off by
-- default: a first consultation that needs a phone call, or a procedure that
-- needs preparing, stays with Recepția until the admin ticks it.
--
-- Run as `postgres`.

ALTER TABLE tier1.visit_types
  ADD COLUMN IF NOT EXISTS online_booking BOOLEAN NOT NULL DEFAULT false;
