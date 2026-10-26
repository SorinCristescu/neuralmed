-- 0119: WhatsApp leaves the database (ticket #80, spec #65, ADR-0002).
--
-- 1. The three columns that only WhatsApp used are dropped:
--    - cabinet_telephony.whatsapp_sender_id (0051), with its indexes;
--    - practices.whatsapp_enabled and platform_service_switch.whatsapp_enabled
--      (0103), the Platform › Clienți switch; «Voce» stays.
--
-- 2. 'whatsapp' stays readable on the rows written before WhatsApp went (old
--    appointments, consents, threads, invitations, letters), but no NEW row
--    may carry it. A CHECK cannot tell old rows from new ones by itself, so
--    each one keys on the row's created_at: 'whatsapp' passes only on rows
--    created before 27 Oct 2026 (Bucharest midnight). An old row stays
--    updatable — an old WhatsApp appointment can still be marked completed —
--    because its created_at never changes.
--
-- Deploy order: the app without these columns (Drizzle schema) is live on
-- production and the demo BEFORE this runs; the old code would select them.
-- Run as `postgres`.

ALTER TABLE tier1.cabinet_telephony DROP COLUMN whatsapp_sender_id;
ALTER TABLE tier1.practices DROP COLUMN whatsapp_enabled;
ALTER TABLE tier1.platform_service_switch DROP COLUMN whatsapp_enabled;

ALTER TABLE tier1.appointments
  ADD CONSTRAINT appointments_no_new_whatsapp
  CHECK (channel <> 'whatsapp' OR created_at < TIMESTAMPTZ '2026-10-27 00:00:00+02');

ALTER TABLE tier1.reception_session
  ADD CONSTRAINT reception_session_no_new_whatsapp
  CHECK (channel <> 'whatsapp' OR created_at < TIMESTAMPTZ '2026-10-27 00:00:00+02');

ALTER TABLE tier2.conversations
  ADD CONSTRAINT conversations_no_new_whatsapp
  CHECK (channel <> 'whatsapp' OR created_at < TIMESTAMPTZ '2026-10-27 00:00:00+02');

ALTER TABLE tier2.consents
  ADD CONSTRAINT consents_no_new_whatsapp
  CHECK (method <> 'whatsapp' OR created_at < TIMESTAMPTZ '2026-10-27 00:00:00+02');

ALTER TABLE tier2.patient_invitation
  ADD CONSTRAINT patient_invitation_no_new_whatsapp
  CHECK (NOT ('whatsapp' = ANY (channels)) OR created_at < TIMESTAMPTZ '2026-10-27 00:00:00+02');

ALTER TABLE tier2.referral_letters
  ADD CONSTRAINT referral_letters_no_new_whatsapp
  CHECK (delivered_via IS DISTINCT FROM 'whatsapp' OR created_at < TIMESTAMPTZ '2026-10-27 00:00:00+02');
