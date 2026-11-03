-- Demo (#95): the simulated inbox. Every e-mail the demo deployment sends or
-- keeps back for a Pacient (src/features/notifications/server/patient-email.ts),
-- shown in Configurator demo › Emailuri către pacienți, so a visitor sees what
-- the patients receive, also those with fictional addresses that nothing
-- reaches. Written only when DEMO_MODE=1 (src/lib/demo/mailbox.ts): the table
-- stays empty in production. Practice-scoped, so the nightly demo reset
-- empties it with the rest of the cabinet. Fictional patients only.
--
-- The number 0129 reserved in the ticket was taken; 0150 is the next free one.

CREATE TABLE IF NOT EXISTS tier1.demo_mailbox (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID        NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  kind        VARCHAR(40) NOT NULL,
  recipient   VARCHAR(320) NOT NULL,
  subject     TEXT        NOT NULL,
  html        TEXT,
  text        TEXT        NOT NULL,
  -- What happened to the real send: sent, failed, or skipped (a fictional
  -- address, the daily cap).
  outcome     VARCHAR(10) NOT NULL CHECK (outcome IN ('sent', 'failed', 'skipped')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS demo_mailbox_practice_idx
  ON tier1.demo_mailbox (practice_id, created_at DESC);

GRANT SELECT, INSERT ON tier1.demo_mailbox TO tier1_worker;
