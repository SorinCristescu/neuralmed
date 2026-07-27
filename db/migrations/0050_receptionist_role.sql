-- New clinical role: receptionist — can operate the calendar / appointments
-- but not clinical records (patients, medications, notes). Stored in
-- members.role alongside physician/assistant/none.

ALTER TABLE tier1.members
  DROP CONSTRAINT IF EXISTS members_role_check;

ALTER TABLE tier1.members
  ADD CONSTRAINT members_role_check
  CHECK (role IN ('physician','assistant','receptionist','none'));
