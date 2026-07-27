-- Ring time before an unanswered call forwards to the AI: 20s → 10s.
--
-- 0051 is already applied, so the default is changed here rather than edited
-- in place — rewriting an applied migration would make CI's shadow-DB replay
-- disagree with production about what the schema is.
--
-- The value must stay a multiple of 5: it is substituted into the GSM
-- supplementary-service code (**61*<nr>**<seconds>#), whose timer field only
-- accepts 5-second steps up to 30. The 5..120 CHECK from 0051 is unchanged;
-- forwardingCodes() clamps and rounds on top of it.

ALTER TABLE tier1.cabinet_telephony
  ALTER COLUMN no_answer_seconds SET DEFAULT 10;

-- Rows still holding the old default were never chosen by anyone — they were
-- inserted by 0051's backfill, which did not set the column. Move them to the
-- new default so existing cabinets behave like new ones. A cabinet that has
-- deliberately picked some other value keeps it.
UPDATE tier1.cabinet_telephony
   SET no_answer_seconds = 10,
       updated_at = now()
 WHERE no_answer_seconds = 20;
