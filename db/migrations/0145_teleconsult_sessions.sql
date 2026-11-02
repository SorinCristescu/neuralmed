-- 0145: Telemedicina, the call (ticket #253, plan docs/plans/telemedicina.md T4).
--
-- tier1.teleconsult_sessions: one row per Teleconsultație, created the first
-- time someone enters the call's window (10 minutes before, Q-B4), not at
-- booking: Whereby deletes a room an hour after its end, so a cancelled or
-- moved Programare leaves nothing behind.
--   provider       «whereby», or «simulated» (the demo, or no WHEREBY_API_KEY)
--   meeting_id, room_url, host_room_url
--                  the Whereby room; host_room_url carries the roomKey that
--                  makes the doctor host. Read by the server only: the patient
--                  gets room_url, the appointment's doctor host_room_url,
--                  each only inside the window.
--   patient_last_seen_at
--                  the patient's page in the waiting room or the call reports
--                  every few seconds; «Vă așteaptă» in Azi reads it (5.4b).
--   doctor_joined_at, admitted_at, identity_verified_at (+ by), ended_at
--                  the call's milestones, for the journal in the Fișa (T7).
--   incidents      technical incidents (a reconnection), for the same journal.
-- No clinical data: who, when, and the room.
--
-- Additive and idempotent. Run as `postgres`, demo first, then production.

BEGIN;

CREATE TABLE IF NOT EXISTS tier1.teleconsult_sessions (
  appointment_id        UUID        PRIMARY KEY REFERENCES tier1.appointments(id) ON DELETE CASCADE,
  practice_id           UUID        NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  provider              TEXT        NOT NULL CHECK (provider IN ('whereby', 'simulated')),
  meeting_id            TEXT,
  room_url              TEXT,
  host_room_url         TEXT,
  room_ends_at          TIMESTAMPTZ NOT NULL,
  patient_arrived_at    TIMESTAMPTZ,
  patient_last_seen_at  TIMESTAMPTZ,
  doctor_joined_at      TIMESTAMPTZ,
  admitted_at           TIMESTAMPTZ,
  identity_verified_at  TIMESTAMPTZ,
  identity_verified_by  UUID,
  ended_at              TIMESTAMPTZ,
  incidents             JSONB       NOT NULL DEFAULT '[]'::jsonb,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT teleconsult_sessions_room CHECK (
    (provider = 'whereby' AND meeting_id IS NOT NULL AND room_url IS NOT NULL AND host_room_url IS NOT NULL)
    OR provider = 'simulated'
  )
);

CREATE INDEX IF NOT EXISTS teleconsult_sessions_practice_idx
  ON tier1.teleconsult_sessions (practice_id, patient_last_seen_at);

COMMIT;
