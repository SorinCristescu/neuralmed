-- 0135: tier1.ai_usage for the doctor's assistant and prompt caching
-- (ticket #101, spec #67).
--
-- 1. The task CHECK accepts every task the code logs. 'lab_extract' (lab
--    reports read off a scan) was missing since it shipped: its usage rows
--    were rejected, and the client swallows that failure (best-effort
--    accounting), so lab extraction cost was silently never recorded. The
--    doctor's assistant gets its own tasks, apart from the reception's chat:
--    'assistant' (lookups, lists) and 'assistant_escalated' (clinical
--    write-ups on the stronger model).
-- 2. Prompt caching: input_tokens counts only what was neither read from
--    nor written to the cache, so the two cache counts complete the bill.
--
-- Additive only: the code that logs the new tasks and columns ships after
-- this runs; the old code keeps working. Run as `postgres`.

ALTER TABLE tier1.ai_usage DROP CONSTRAINT ai_usage_task_check;
ALTER TABLE tier1.ai_usage ADD CONSTRAINT ai_usage_task_check
  CHECK (task IN ('classify','chat','chat_escalated','redact_pass','extract',
                  'form_draft','summary','referral','lab_extract',
                  'assistant','assistant_escalated'));

ALTER TABLE tier1.ai_usage
  ADD COLUMN IF NOT EXISTS cache_read_tokens  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cache_write_tokens INTEGER NOT NULL DEFAULT 0;
