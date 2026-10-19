-- 0079_appointment_rescheduled.sql
--
-- A reschedule rewrote starts_at/ends_at in place and left no trace, so the
-- calendar could not say how many appointments were moved. The move is now
-- recorded on the row: when it last happened and how many times.
--
-- Earlier moves are unknown (count starts at 0 for existing rows).
--
-- Run as `postgres`.
ALTER TABLE tier1.appointments
  ADD COLUMN IF NOT EXISTS rescheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reschedule_count INTEGER NOT NULL DEFAULT 0;
