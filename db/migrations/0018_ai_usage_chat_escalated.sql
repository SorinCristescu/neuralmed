-- 0018 (phase-3 review fix): TASK-051 added the 'chat_escalated' AI task
-- (FR-016 Sonnet retry) but tier1.ai_usage's CHECK still allowed only the
-- original five — every escalated turn's usage insert failed, silently
-- dropping the most expensive model calls from per-practice accounting.

ALTER TABLE tier1.ai_usage DROP CONSTRAINT ai_usage_task_check;
ALTER TABLE tier1.ai_usage ADD CONSTRAINT ai_usage_task_check
  CHECK (task IN ('classify','chat','chat_escalated','redact_pass','extract','form_draft'));
