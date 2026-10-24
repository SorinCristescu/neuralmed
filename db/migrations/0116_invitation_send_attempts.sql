-- 0116 — an invitation that cannot be sent is no longer retried forever (#74, replaces #58).
--
-- Until now a form invitation whose send failed simply stayed unsent: the
-- job (src/inngest/send-invitations.ts) picked it up again every 15 minutes,
-- minting and revoking a key each time, without limit, and nothing told the
-- front desk why the patient never got the link.
--
--   send_attempts         how many times the first message was attempted
--                         (the job or «Retrimite linkul»), successes included
--   last_send_error       why the last attempt failed: no_channel · no_token ·
--                         not_sent; NULL once a message went out
--   last_send_attempt_at  when the last attempt ran
--   send_failed_at        set at the 3rd failed attempt: the job no longer
--                         picks the invitation up; Recepția sees it on the
--                         Fișă and can resend by hand
--
-- Only an invitation that never reached the patient (sent_at IS NULL) counts
-- attempts: a failed resend of a link that already went out is reported to
-- whoever pressed the button, not recorded as a failed invitation. Two
-- refusals are not attempts either: an invitation with no phone and no email
-- (QR only, nothing to send to), and a demo e-mail held back by the daily cap
-- (a deferral: a later job run sends it).
--
-- Run as `postgres`.

ALTER TABLE tier2.patient_invitation
  ADD COLUMN IF NOT EXISTS send_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_send_error TEXT,
  ADD COLUMN IF NOT EXISTS last_send_attempt_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS send_failed_at TIMESTAMPTZ;

ALTER TABLE tier2.patient_invitation DROP CONSTRAINT IF EXISTS patient_invitation_send_attempts_check;
ALTER TABLE tier2.patient_invitation ADD CONSTRAINT patient_invitation_send_attempts_check
  CHECK (send_attempts >= 0);

-- An invitation is marked failed only after it was attempted and failed.
ALTER TABLE tier2.patient_invitation DROP CONSTRAINT IF EXISTS patient_invitation_failed_has_error_check;
ALTER TABLE tier2.patient_invitation ADD CONSTRAINT patient_invitation_failed_has_error_check
  CHECK (send_failed_at IS NULL OR (send_attempts >= 1 AND last_send_error IS NOT NULL));

COMMENT ON COLUMN tier2.patient_invitation.send_failed_at IS
  'Set when the first message failed 3 times (#74): the send-invitations job '
  'no longer retries it. Cleared when a manual resend delivers.';
