-- 0035: billing lifecycle state (TASK-065, PRD §10 Webhook Handling).
--
-- subscription_tier stays the FEATURE gate (which tier's features exist).
-- billing_status is the ACCOUNT-HEALTH gate layered on top:
--   active   — paid/trialing: full access.
--   past_due — invoice.payment_failed: a 7-day grace banner; AI still on.
--   grace    — grace elapsed OR subscription deleted: READ-ONLY (data +
--              exports stay up, AI features off). Never deletion.
-- grace_until stamps when past_due tips into read-only (banners count down).

ALTER TABLE tier1.practices
  ADD COLUMN billing_status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (billing_status IN ('active', 'past_due', 'grace')),
  ADD COLUMN grace_until TIMESTAMPTZ;
