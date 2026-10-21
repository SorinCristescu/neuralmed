-- 0097_demo_caller_phone.sql
-- Demo deployment only (docs/plans/demo-receptie-vocala.md): one Twilio
-- number serves every demo cabinet, so an inbound demo call is routed by the
-- CALLER's phone (Twilio `From`), not by the dialled number. Each demo
-- cabinet stores the phone its owner calls from: filled from the prospect's
-- demo request (via Clerk metadata) and editable on the Recepție screen.
-- Null on every real cabinet. Tier1: B2B prospect contact data, no PHI; it
-- goes away with the demo cabinet.

ALTER TABLE tier1.practices
  ADD COLUMN demo_caller_phone VARCHAR(32),       -- E.164, e.g. +40721111222
  ADD COLUMN demo_caller_phone_at TIMESTAMPTZ;    -- when it was last set

CREATE INDEX practices_demo_caller_phone_idx
  ON tier1.practices (demo_caller_phone, demo_caller_phone_at DESC)
  WHERE demo_caller_phone IS NOT NULL;
