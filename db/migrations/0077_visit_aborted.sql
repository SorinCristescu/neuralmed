-- 0077_visit_aborted.sql
--
-- A physician can ABORT a consultation capture: the audio is deleted from
-- storage, the recording row is removed (recordings_physician_all already
-- allows the owner to delete — audio has a retention lifecycle), and the
-- visit is closed as 'aborted' instead of 'ended', so visit.ended is never
-- emitted and nothing reaches transcription.
--
-- The visit row itself is KEPT, not deleted: tier2.visits has no DELETE
-- policy by design, and "a capture was started and abandoned at 10:42" is
-- part of the audit trail. Every visit reader either allow-lists statuses or
-- was taught to skip 'aborted' in the same change.
--
-- Run as `postgres`.
ALTER TABLE tier2.visits DROP CONSTRAINT visits_status_check;
ALTER TABLE tier2.visits ADD CONSTRAINT visits_status_check
  CHECK (status IN ('in_progress','ended','processing','draft_ready','confirmed','manual','aborted'));
