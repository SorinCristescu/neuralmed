-- 0142: the notification center's read state and the patient events
-- (ticket #180, 7.14).
--
-- tier2.notification_events: what a patient did on their own, from the
-- portal or the patient app, that the cabinet should hear about:
--   portal_booked     a new appointment
--   portal_moved      an appointment moved to another time
--   portal_cancelled  an appointment cancelled
--   form_completed    a form filled in (portal or the e-mailed link)
-- Written by the member-less system context at the moment it happens
-- (there is no other record of WHO moved or cancelled an appointment).
-- Who sees one:
--   the physician of the appointment / of the form (physician_id);
--   for appointments, the Recepție, the assistants and the Admini;
--   for forms, the assistants and the Admini (not the Recepție: a form is
--   clinical even when the event shows only its name).
-- Nothing is updated; the Pacient's record going away takes its events.
--
-- tier2.notification_reads: one row per member and notification they have
-- read. item_id is the notification's own id (a task id, "event:<id>",
-- "draft:<visit id>", "msg:<patient id>:<last message>", "appt:<id>"), so a
-- read mark works for every source without touching it. Each member sees
-- and writes only their own marks.
--
-- Additive and idempotent. Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.notification_events (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id  UUID        NOT NULL,
  kind         TEXT        NOT NULL
    CHECK (kind IN ('portal_booked', 'portal_moved', 'portal_cancelled', 'form_completed')),
  physician_id UUID,
  patient_id   UUID        NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  -- Non-clinical facts only: appointment id and times, the form's name.
  detail       JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notification_events_practice_idx
  ON tier2.notification_events (practice_id, created_at DESC);

ALTER TABLE tier2.notification_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.notification_events FROM tier2_worker;
GRANT SELECT, INSERT ON tier2.notification_events TO tier2_worker;

DROP POLICY IF EXISTS notification_events_select ON tier2.notification_events;
CREATE POLICY notification_events_select ON tier2.notification_events
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid)
      OR current_setting('app.is_admin', true) = 'true'
      OR (kind <> 'form_completed'
        AND NULLIF(current_setting('app.member_role', true), '') IN ('assistant', 'receptionist'))
      OR (kind = 'form_completed'
        AND NULLIF(current_setting('app.member_role', true), '') = 'assistant')
    )
  );

-- Only the member-less system context writes events (no RETURNING: the
-- select policy has no arm for it, so ids are generated app-side).
DROP POLICY IF EXISTS notification_events_insert_system ON tier2.notification_events;
CREATE POLICY notification_events_insert_system ON tier2.notification_events
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_id', true), '') IS NULL
    AND current_setting('app.member_role', true) = 'none'
  );

CREATE TABLE IF NOT EXISTS tier2.notification_reads (
  member_id   UUID        NOT NULL,
  practice_id UUID        NOT NULL,
  item_id     TEXT        NOT NULL CHECK (char_length(item_id) BETWEEN 1 AND 120),
  read_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (member_id, item_id)
);

ALTER TABLE tier2.notification_reads ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON tier2.notification_reads FROM tier2_worker;
GRANT SELECT, INSERT, DELETE ON tier2.notification_reads TO tier2_worker;

DROP POLICY IF EXISTS notification_reads_own ON tier2.notification_reads;
CREATE POLICY notification_reads_own ON tier2.notification_reads
  FOR ALL TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND member_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND member_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
