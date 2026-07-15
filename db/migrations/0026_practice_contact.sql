-- 0026: practices contact details + postal address for the Platform HQ
-- "Clienți" list/detail. All non-PHI business data (a clinic's own address).
-- Nullable — onboarding / practice settings populate them; no backfill needed.
-- Run as `postgres`.

ALTER TABLE tier1.practices
  ADD COLUMN contact_email VARCHAR(255),
  ADD COLUMN contact_phone VARCHAR(32),
  ADD COLUMN address_line  VARCHAR(255),
  ADD COLUMN city          VARCHAR(120),
  ADD COLUMN county        VARCHAR(120),
  ADD COLUMN postal_code   VARCHAR(20);
