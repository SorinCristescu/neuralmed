-- 0118: Recepția sees and resolves «Lipsește emailul» (ticket #76, spec #65).
--
-- At a phone booking the Recepția AI asks for the Pacient's email. When the
-- Fișă still has none afterwards, the Programare stands and the cabinet gets
-- a task (source 'missing_email', assigned to the assistants) to call and
-- record it. Recepția does this work, so the receptionist arm 0108 opened for
-- portal_link now covers missing_email too — never the clinical sources
-- (triage, follow-ups, red flags), which stay as they were.
--
-- The other arms are copied verbatim from 0108. The update check keeps a
-- receptionist to these kinds of task: she resolves them, she cannot turn
-- one into another.
--
-- One open missing_email task per Pacient: a second booking without the
-- email does not ask Recepția twice (createSystemTask inserts a missing_email
-- task with ON CONFLICT on this index). An address dictated on a later call
-- is added to the open task that has none (ON CONFLICT DO UPDATE ...
-- RETURNING), so the member-less system context (app.member_role 'none', no
-- member id) may see and update open missing_email tasks of its practice —
-- those only. Run as `postgres`.

DROP POLICY tasks_select_role ON tier2.tasks;
DROP POLICY tasks_update_role ON tier2.tasks;

CREATE POLICY tasks_select_role ON tier2.tasks
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (assignee_role = 'assistant'
        AND (NULLIF(current_setting('app.member_role', true), '') = 'assistant'
             OR current_setting('app.is_admin', true) = 'true'))
      OR (assignee_role = 'assistant'
        AND source IN ('portal_link', 'missing_email')
        AND NULLIF(current_setting('app.member_role', true), '') = 'receptionist')
      OR (assignee_role = 'physician'
        AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND (physician_id IS NULL
             OR physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid))
    )
  );

CREATE POLICY tasks_update_role ON tier2.tasks
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (assignee_role = 'assistant'
        AND (NULLIF(current_setting('app.member_role', true), '') = 'assistant'
             OR current_setting('app.is_admin', true) = 'true'))
      OR (assignee_role = 'assistant'
        AND source IN ('portal_link', 'missing_email')
        AND NULLIF(current_setting('app.member_role', true), '') = 'receptionist')
      OR (assignee_role = 'physician'
        AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND (physician_id IS NULL
             OR physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid))
    )
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (NULLIF(current_setting('app.member_role', true), '') IS DISTINCT FROM 'receptionist'
         OR current_setting('app.is_admin', true) = 'true'
         OR (assignee_role = 'assistant' AND source IN ('portal_link', 'missing_email')))
  );

CREATE UNIQUE INDEX tasks_one_open_missing_email
  ON tier2.tasks (practice_id, patient_id)
  WHERE source = 'missing_email' AND status = 'open';

CREATE POLICY tasks_select_system_missing_email ON tier2.tasks
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND source = 'missing_email'
    AND status = 'open'
    AND NULLIF(current_setting('app.member_id', true), '') IS NULL
    AND current_setting('app.member_role', true) = 'none'
  );

CREATE POLICY tasks_update_system_missing_email ON tier2.tasks
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND source = 'missing_email'
    AND status = 'open'
    AND NULLIF(current_setting('app.member_id', true), '') IS NULL
    AND current_setting('app.member_role', true) = 'none'
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND source = 'missing_email'
    AND status = 'open'
    AND NULLIF(current_setting('app.member_id', true), '') IS NULL
    AND current_setting('app.member_role', true) = 'none'
  );
