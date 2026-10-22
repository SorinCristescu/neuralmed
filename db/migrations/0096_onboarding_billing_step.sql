-- 0096_onboarding_billing_step.sql
-- Onboarding gains a last step, 'billing' (docs/plans/stripe-onboarding.md):
-- the admin picks a plan and enters a card; Stripe starts the subscription
-- with a 7-day trial, and only then does the practice become 'active'.
-- Order: created → contact → team → operational → billing → active.
-- Existing rows are left where they are. Run as `postgres`.

ALTER TABLE tier1.practices
  DROP CONSTRAINT IF EXISTS practices_onboarding_state_check;

ALTER TABLE tier1.practices
  ADD CONSTRAINT practices_onboarding_state_check
  CHECK (onboarding_state IN ('created','contact','team','operational','billing','active'));
