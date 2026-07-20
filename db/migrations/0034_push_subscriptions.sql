-- 0034: tier1.push_subscriptions (TASK-063) — Web Push (VAPID) endpoints for
-- HIGH-priority in-app notifications. tier1, non-PHI: a browser push
-- subscription is an opaque endpoint URL + two crypto keys, no clinical
-- content ever. Payloads sent to these are content-minimal by design (§4)
-- — "you have a new alert," never the detail.
--
-- One row per (member, endpoint) — a member may subscribe several devices.
-- No RLS: tier1 is app-scoped (tier1_worker), and the send path filters by
-- member_id explicitly. ON DELETE CASCADE with the member.

CREATE TABLE tier1.push_subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   UUID NOT NULL REFERENCES tier1.members(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX push_subscriptions_member_idx
  ON tier1.push_subscriptions (member_id);
