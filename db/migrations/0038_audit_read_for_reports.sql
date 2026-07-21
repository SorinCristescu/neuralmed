-- 0038: read-only audit access for the compliance reports (TASK-070,
-- reports-and-notifications §2.4). The access-log report ("who accessed
-- which chart, when" — a GDPR accountability requirement) and the team-
-- activity report need to READ audit.access_log, which until now no app
-- role could (audit_writer is INSERT-only; tier workers had no grants).
--
-- Scope model: audit.access_log has no RLS; tier1_worker is the app-scoped
-- role and the report layer filters practice_id = ctx.practiceId in code —
-- the same trust level as every tier1 table. The grant is SELECT ONLY:
-- the log stays immutable from the app (no INSERT/UPDATE/DELETE), and
-- audit WRITES keep flowing exclusively through audit_writer.

GRANT USAGE ON SCHEMA audit TO tier1_worker;
GRANT SELECT ON audit.access_log TO tier1_worker;
