-- Single reception number + per-practice reception voice.
--
-- whatsapp_number and voice_number collapse into ONE reception_phone: Twilio
-- serves both channels from a single number, and the two-column model let the
-- values drift. The number is declared during onboarding by the practice, then
-- provisioned (ported or purchased) in Twilio by platform staff — until that
-- happens it cannot route, which is what reception_phone_active records.
--
-- reception_phone stays NULLABLE on purpose: existing practices have no number
-- and a NOT NULL constraint would fail this migration outright. "Required" is
-- enforced in the onboarding step and the account form, where it can be
-- explained to a human.
--
-- reception_phone_active gates every To → practice lookup, so an unprovisioned
-- (or mistyped) number can never shadow another practice's inbound routing.

ALTER TABLE tier1.practices
  ADD COLUMN reception_phone        VARCHAR(32),
  ADD COLUMN reception_phone_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN reception_voice_id     TEXT REFERENCES tier1.voices(voice_id);

-- Backfill: whatsapp_number is the number that actually routed today, so it
-- wins; voice_number is the fallback.
UPDATE tier1.practices
  SET reception_phone = COALESCE(whatsapp_number, voice_number);

-- Activation, and the duplicate problem this migration exposes.
--
-- Several numbers are currently shared by more than one practice (seed/demo
-- leftovers). That was ALREADY broken: the old lookup did findFirst() on the
-- number, so inbound traffic for a shared number went to an arbitrary
-- practice. The unique index below makes that state unrepresentable, so the
-- backfill has to pick a winner rather than fail.
--
-- Winner = most recently updated (the one most likely still in use), ties
-- broken by id so the result is deterministic on re-run. Losers KEEP their
-- number but stay inactive: no data is destroyed, and platform staff resolve
-- the collision from Platform → Clienți.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY reception_phone
           ORDER BY updated_at DESC, created_at DESC, id
         ) AS rn
    FROM tier1.practices
   WHERE whatsapp_number IS NOT NULL
)
UPDATE tier1.practices p
   SET reception_phone_active = true
  FROM ranked r
 WHERE r.id = p.id AND r.rn = 1;

ALTER TABLE tier1.practices
  DROP COLUMN whatsapp_number,
  DROP COLUMN voice_number;

-- Inbound webhooks resolve a practice by number on every call/message, and
-- only ever consider active numbers.
CREATE INDEX practices_reception_phone_idx
  ON tier1.practices (reception_phone)
  WHERE reception_phone_active;

-- Two practices must never claim the same live number, or inbound routing
-- would be ambiguous. Partial: unprovisioned duplicates are tolerated until
-- someone tries to activate the second one.
CREATE UNIQUE INDEX practices_reception_phone_unique
  ON tier1.practices (reception_phone)
  WHERE reception_phone_active AND reception_phone IS NOT NULL;
