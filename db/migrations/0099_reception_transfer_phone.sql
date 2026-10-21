-- 0099_reception_transfer_phone.sql
-- Live transfer from the phone receptionist to a person
-- (docs/plans/receptie-ai-v2.md §4.7): the number the AI transfers a caller
-- to — typically the assistant's mobile, NOT the cabinet line (that line is
-- the one that just went unanswered and forwarded here). E.164; NULL = no
-- live transfer, the receptionist takes a message instead. Tier1, no PHI.
-- Run as `postgres`.

ALTER TABLE tier1.cabinet_telephony
  ADD COLUMN IF NOT EXISTS transfer_phone VARCHAR(32);
