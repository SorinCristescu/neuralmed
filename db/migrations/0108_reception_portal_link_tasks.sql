-- 0108: Recepția sees and resolves the portal-link tasks (spec #1, D13).
--
-- When the portal cannot tell which record of a family an account is, the
-- cabinet gets a task «Cont din portal de legat — sunați pacientul»
-- (source 'portal_link', assigned to the assistants). Recepția does this
-- work, but the role-shaped task policies (0019) show assistant tasks only
-- to assistants and admins. This adds ONE arm: a receptionist sees and
-- resolves the portal_link tasks — never the clinical ones (triage, follow-
-- ups, red flags), which stay as they were.
--
-- The other arms are copied verbatim from 0019. The update check keeps a
-- receptionist to that one kind of task: she resolves it, she cannot turn
-- it into another. Run as `postgres`.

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
        AND source = 'portal_link'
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
        AND source = 'portal_link'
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
         OR (assignee_role = 'assistant' AND source = 'portal_link'))
  );
