-- 0138_support.sql
-- Suport (docs/plans/suport-cabinete.md, #223): sesizări sent to the platform
-- team (bug, improvement, new feature, question), with a reply thread and
-- screenshots. Each sesizare has a number, shown as S-0042.
--
-- Two sources:
--   cabinet: a real cabinet's admin, from /support in the main app.
--   demo:    a visitor of the demo app. The demo has its own database,
--            wiped nightly, so it relays to the main app (POST
--            /api/support/relay) and the row lives HERE. demo_kind says who
--            the visitor is; for a prospect, demo_access_id points to their
--            access (name, practice, e-mail).
--
-- Tier1: business data, no PHI by design (the UI warns not to put patient
-- data in text or screenshots). Screenshots live in the private storage
-- bucket "support-attachments"; only their paths are stored here.
-- Written by the cabinet / relay actions and the platform; read by both.

CREATE TABLE tier1.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The sesizare's number for people: S-0042 (src/features/support/support.ts).
  number INTEGER GENERATED ALWAYS AS IDENTITY UNIQUE,
  source VARCHAR(8) NOT NULL CHECK (source IN ('cabinet','demo')),
  category VARCHAR(12) NOT NULL CHECK (category IN ('bug','improvement','feature','question')),
  subject VARCHAR(120) NOT NULL CHECK (length(btrim(subject)) > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','in_progress','resolved','closed')),
  -- Sender. A demo visitor who is a member of a real cabinet also gets
  -- that cabinet's practice_id (matched by their Clerk org).
  practice_id UUID REFERENCES tier1.practices(id) ON DELETE CASCADE,
  member_id UUID REFERENCES tier1.members(id) ON DELETE SET NULL,
  clerk_user_id VARCHAR(64) NOT NULL,
  sender_name VARCHAR(160) NOT NULL,
  sender_email VARCHAR(255),
  -- Demo origin.
  demo_kind VARCHAR(8) CHECK (demo_kind IN ('prospect','staff','org')),
  demo_access_id UUID REFERENCES tier1.demo_access(id) ON DELETE SET NULL,
  -- Where the problem was seen, and on what.
  page_path VARCHAR(300),
  user_agent VARCHAR(400),
  app_version VARCHAR(64),
  -- Read state on each side (unread = a message from the other side after it).
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cabinet_read_at TIMESTAMPTZ,
  platform_read_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  -- The GitHub issue opened from Platformă › Suport (once per sesizare).
  github_issue_number INTEGER,
  github_issue_url VARCHAR(300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT support_tickets_source_shape CHECK (
    (source = 'cabinet' AND practice_id IS NOT NULL AND demo_kind IS NULL AND demo_access_id IS NULL)
    OR (source = 'demo' AND demo_kind IS NOT NULL)
  )
);

CREATE INDEX support_tickets_practice_idx
  ON tier1.support_tickets (practice_id, last_message_at DESC);
CREATE INDEX support_tickets_sender_idx
  ON tier1.support_tickets (source, clerk_user_id, last_message_at DESC);
CREATE INDEX support_tickets_status_idx
  ON tier1.support_tickets (status, last_message_at DESC);

CREATE TRIGGER support_tickets_set_updated_at
  BEFORE UPDATE ON tier1.support_tickets
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- The thread. The first message is the description.
CREATE TABLE tier1.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tier1.support_tickets(id) ON DELETE CASCADE,
  author VARCHAR(8) NOT NULL CHECK (author IN ('cabinet','platform')),
  author_clerk_user_id VARCHAR(64) NOT NULL,
  author_name VARCHAR(160) NOT NULL,
  body VARCHAR(5000) NOT NULL CHECK (length(btrim(body)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX support_messages_ticket_idx
  ON tier1.support_messages (ticket_id, created_at);

-- Screenshots attached to a message (bucket "support-attachments",
-- path <ticket_id>/<uuid>). Deleted from storage 90 days after closing.
CREATE TABLE tier1.support_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tier1.support_tickets(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES tier1.support_messages(id) ON DELETE CASCADE,
  storage_path VARCHAR(200) NOT NULL UNIQUE,
  mime VARCHAR(16) NOT NULL CHECK (mime IN ('image/png','image/jpeg')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  purged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX support_attachments_ticket_idx
  ON tier1.support_attachments (ticket_id);
