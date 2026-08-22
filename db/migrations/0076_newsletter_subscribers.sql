-- 0076_newsletter_subscribers.sql
--
-- Newsletter signups from the public /contact page. B2B marketing contact
-- under consent (the form states what is sent and links to unsubscribe by
-- email). Email is the identity — one row per address (lowercased on write);
-- re-subscribing is a no-op. No IPs stored (data minimisation, same as
-- demo_bookings). Provider sync (Resend audiences) is a later job that
-- reads this table; `unsubscribed_at` is the opt-out marker it honours.
--
-- Run as `postgres`.
CREATE TABLE tier1.newsletter_subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,          -- stored lowercased by the action
  lang CHAR(2) NOT NULL DEFAULT 'ro' CHECK (lang IN ('ro', 'en')),
  source VARCHAR(40) NOT NULL DEFAULT 'contact',   -- which page/form
  consent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unsubscribed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
