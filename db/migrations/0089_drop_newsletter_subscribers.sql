-- 0089_drop_newsletter_subscribers.sql
-- The /contact newsletter form now writes to tier1.newsletters (0088).
-- tier1.newsletter_subscribers (0076) is no longer read or written, and
-- held no rows in production when it was retired.

DROP TABLE IF EXISTS tier1.newsletter_subscribers;
