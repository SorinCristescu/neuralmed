-- 0019: member roles become two independent dimensions.
--   is_admin      -> manage the organization (business surface)
--   clinical_role -> physician | assistant | none (clinical surface + scoping)
-- Authorization moves fully to the DB; Clerk keeps only built-in org:admin/member.

-- DECISION (pre-flight): keep the column named `role` (it now holds the
-- CLINICAL function physician|assistant|none) to avoid churning appointments.ts
-- + ~7 test seeds. Only the admin dimension is new.
ALTER TABLE tier1.members
  ADD COLUMN is_admin boolean NOT NULL DEFAULT false;

-- Widen `role`'s domain to the clinical function and default to 'none'.
ALTER TABLE tier1.members DROP CONSTRAINT members_role_check;
ALTER TABLE tier1.members ALTER COLUMN role SET DEFAULT 'none';

-- Backfill: admins lose their clinical function; physicians/assistants keep it.
UPDATE tier1.members SET is_admin = true, role = 'none' WHERE role = 'admin';
-- (physician/assistant rows already hold the correct role; is_admin stays false)

ALTER TABLE tier1.members
  ADD CONSTRAINT members_role_check
  CHECK (role IN ('physician','assistant','none'));

-- Rework tier2.tasks RLS: the old policies granted assistant tasks to
-- member_role IN ('assistant','admin'). 'admin' is no longer a member_role;
-- an admin is now flagged by app.is_admin. Recreate both policies.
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
      OR (assignee_role = 'physician'
        AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND (physician_id IS NULL
             OR physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid))
    )
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );
