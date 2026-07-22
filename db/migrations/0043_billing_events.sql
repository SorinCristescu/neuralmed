-- W3 / TASK-111: append-only billing event log, written by the Stripe
-- webhook alongside the practices patch. Business data (tier1) — powers the
-- platform financial view (MRR trend, churn events) which the mutable
-- practices row cannot reconstruct.
CREATE TABLE tier1.billing_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  stripe_event_type VARCHAR(60) NOT NULL,
  subscription_tier VARCHAR(20),
  billing_status VARCHAR(20),
  grace_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX billing_events_practice_idx
  ON tier1.billing_events (practice_id, created_at DESC);
CREATE INDEX billing_events_created_idx ON tier1.billing_events (created_at);
