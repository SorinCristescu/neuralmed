-- Add the prospect cabinet's address + city to demo bookings. Collected on
-- the public /demo form (both required at the app layer; city is a dropdown
-- defaulting to București) so the founder knows where the cabinet is before
-- confirming the visit. B2B entity data under legitimate interest.

ALTER TABLE tier1.demo_bookings
  ADD COLUMN address VARCHAR(300),
  ADD COLUMN city    VARCHAR(80);
