-- 0088_newsletters.sql
-- Newsletter list: the addresses submitted through the newsletter form on
-- /contact. One row per address; the list the newsletter is sent to.
-- Tier1 (contact data of prospects, no PHI). Read by the platform
-- (Baze de date → Newslettere, superAdmin), written only by the public
-- subscribeNewsletter action.

CREATE TABLE tier1.newsletters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,     -- stored lower-cased
  lang CHAR(2) NOT NULL DEFAULT 'ro' CHECK (lang IN ('ro','en')),
  source VARCHAR(40) NOT NULL DEFAULT 'contact',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unsubscribed_at TIMESTAMPTZ             -- set by a future unsubscribe link
);

CREATE INDEX newsletters_created_idx ON tier1.newsletters (created_at DESC);
