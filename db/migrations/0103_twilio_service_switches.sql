-- 0103_twilio_service_switches.sql
-- Platform → Clienți: two switches per client, Voce and WhatsApp, so the
-- Twilio bill is under the platform's control. Off means nothing goes through
-- Twilio for that cabinet:
--   voice_enabled = false    → inbound calls are rejected (<Reject/>, not
--                              answered, so Twilio bills no minutes);
--   whatsapp_enabled = false → nothing is sent (reminders, confirmations,
--                              invitations, follow-ups, agent replies).
-- Default TRUE keeps every cabinet working as it does today.
--
-- The demo deployment has its own database and its own shared Twilio number,
-- so its switches cannot live on a practice row the platform can see. They
-- live here, in tier1.platform_service_switch (scope 'demo'), and the demo
-- reads them from the production app (GET /api/service-switches/demo).
-- Tier1, no PHI, no RLS: written only by superAdmin platform actions.
-- Run as `postgres`.

ALTER TABLE tier1.practices
  ADD COLUMN IF NOT EXISTS voice_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS whatsapp_enabled BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS tier1.platform_service_switch (
  scope TEXT PRIMARY KEY CHECK (scope IN ('demo')),
  voice_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  whatsapp_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT,                                    -- staff clerk user id
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS platform_service_switch_set_updated_at ON tier1.platform_service_switch;
CREATE TRIGGER platform_service_switch_set_updated_at
  BEFORE UPDATE ON tier1.platform_service_switch
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

GRANT SELECT, INSERT, UPDATE ON tier1.platform_service_switch TO tier1_worker;

INSERT INTO tier1.platform_service_switch (scope) VALUES ('demo') ON CONFLICT DO NOTHING;
