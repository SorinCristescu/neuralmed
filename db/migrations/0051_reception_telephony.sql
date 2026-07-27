-- Reception telephony: the cabinet keeps its own line, we provision a second
-- number, and the AI answers only what human reception did not.
--
-- ARCHITECTURE (brief §1, Invariant #1 — "we never port the cabinet's number"):
--
--   patient dials real_phone (stays at Orange/Vodafone/Digi/Telekom)
--     → human reception rings no_answer_seconds
--     → carrier conditional-forwards on no-answer
--     → twilio_number (dedicated, provisioned by us)
--     → one shared webhook → resolveCabinet(To) → this row
--
-- `To` is the only reliably-delivered identifier (Romanian carriers do not
-- reliably send ForwardedFrom), which is why every cabinet needs its OWN
-- Twilio number: To → practice is then unambiguous.
--
-- Telephony moves OUT of tier1.practices: whatsapp_number/voice_number were
-- two half-columns for one concept, and neither could express "the cabinet's
-- own line" vs "the number we provisioned" — the distinction the whole
-- fallback architecture rests on.

CREATE TABLE tier1.cabinet_telephony (
  -- Not the Clerk org id (that is text); practices.id is our uuid key.
  practice_id          UUID PRIMARY KEY REFERENCES tier1.practices(id) ON DELETE CASCADE,

  -- The cabinet's OWN number, declared during onboarding. Never ported,
  -- never dialled by us — it exists so we can generate the right carrier
  -- forwarding codes and show the cabinet what to configure.
  -- Nullable at the DB layer: existing practices have none and a NOT NULL
  -- would fail this migration. Required by the onboarding step instead,
  -- where it can be explained to a human.
  real_phone           VARCHAR(32),

  -- The number WE provision. Inbound routing matches on this.
  twilio_number        VARCHAR(32) UNIQUE,
  twilio_number_sid    TEXT,
  whatsapp_sender_id   VARCHAR(64) UNIQUE,

  carrier              VARCHAR(16)
    CHECK (carrier IS NULL OR carrier IN ('orange','vodafone','digi','telekom')),

  -- Set only after a real unanswered test call landed on twilio_number and
  -- resolved this cabinet (brief §9.5).
  forwarding_verified  BOOLEAN NOT NULL DEFAULT false,

  -- Premium gate + the master switch. Inbound routing requires this: a
  -- number that exists but is not enabled must never capture traffic.
  ai_reception_enabled BOOLEAN NOT NULL DEFAULT false,

  no_answer_seconds    INT NOT NULL DEFAULT 20
    CHECK (no_answer_seconds BETWEEN 5 AND 120),

  agent_voice_id       TEXT REFERENCES tier1.voices(voice_id),
  greeting_name        VARCHAR(120),

  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Backfill: practices.whatsapp_number was in fact the number WE provisioned
-- (it is what inbound Twilio traffic matched), so it becomes twilio_number.
-- contact_phone is the cabinet's own line → real_phone.
--
-- Duplicate twilio_numbers exist today (seed/demo leftovers) and the UNIQUE
-- above would reject them. That state was ALREADY broken: the old lookup did
-- findFirst() on the number, so inbound traffic for a shared number reached
-- an arbitrary practice. Keep one row per number — most recently updated
-- wins, ties broken by id for determinism — and leave the losers without a
-- telephony row for staff to resolve.
WITH ranked AS (
  SELECT id, whatsapp_number, contact_phone, name,
         row_number() OVER (
           PARTITION BY whatsapp_number
           ORDER BY updated_at DESC, created_at DESC, id
         ) AS rn
    FROM tier1.practices
   WHERE whatsapp_number IS NOT NULL
)
INSERT INTO tier1.cabinet_telephony
  (practice_id, real_phone, twilio_number, greeting_name,
   forwarding_verified, ai_reception_enabled)
SELECT id, contact_phone, whatsapp_number, name,
       -- These numbers were already routing, so treat them as verified and
       -- enabled; anything else would take live cabinets offline.
       true, true
  FROM ranked
 WHERE rn = 1;

-- Practices that never had a provisioned number but did declare their own
-- line keep it, so onboarding does not have to re-ask.
--
-- contact_phone is free-text national format ("0771 155 112"); real_phone is
-- E.164 everywhere else in the app, so normalise on the way in rather than
-- leaving a column with two spellings of the same number. Anything that is
-- not a recognisable RO number is carried over verbatim — better an odd value
-- a human can see and fix than a silently dropped one.
INSERT INTO tier1.cabinet_telephony (practice_id, real_phone, greeting_name)
SELECT p.id,
       CASE
         WHEN regexp_replace(p.contact_phone, '\D', '', 'g') ~ '^0[237][0-9]{8}$'
           THEN '+40' || substring(regexp_replace(p.contact_phone, '\D', '', 'g') FROM 2)
         ELSE p.contact_phone
       END,
       p.name
  FROM tier1.practices p
 WHERE p.contact_phone IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM tier1.cabinet_telephony t WHERE t.practice_id = p.id
   );

ALTER TABLE tier1.practices
  DROP COLUMN whatsapp_number,
  DROP COLUMN voice_number;

-- Inbound resolves by number on every call/message, and only ever considers
-- cabinets with AI reception switched on.
CREATE INDEX cabinet_telephony_twilio_number_idx
  ON tier1.cabinet_telephony (twilio_number)
  WHERE ai_reception_enabled;

CREATE INDEX cabinet_telephony_whatsapp_sender_idx
  ON tier1.cabinet_telephony (whatsapp_sender_id)
  WHERE ai_reception_enabled;

-- ---------------------------------------------------------------------------
-- Reception session log (brief §3, Invariant #8: every booking action is
-- logged and auditable, with the confirmation step recorded).
--
-- Tier 1 / non-PHI by construction: the caller id is stored HASHED, and the
-- outcome is a closed enum, never free text. Raw transcripts are PHI and do
-- NOT live here — transcript_ref is a pointer into the tier2-controlled store
-- for the cases where one is retained at all (brief §7).
-- ---------------------------------------------------------------------------
CREATE TABLE tier1.reception_session (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id    UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  channel        VARCHAR(10) NOT NULL CHECK (channel IN ('voice','whatsapp')),

  -- SHA-256 of the caller's E.164 number — enough to correlate a caller's
  -- sessions without storing the number itself.
  from_hash      CHAR(64),

  -- Twilio CallSid / conversation key, so a session can be tied back to a
  -- carrier-side record during an incident.
  channel_ref    VARCHAR(64),

  started_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at       TIMESTAMPTZ,
  outcome        VARCHAR(24) CHECK (outcome IN (
                   'booked','rescheduled','cancelled','reconfirmed',
                   'info_only','escalated_urgent','escalated_human','abandoned',
                   'refused_zrm'
                 )),
  action_ref     UUID REFERENCES tier1.appointments(id) ON DELETE SET NULL,
  transcript_ref TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX reception_session_practice_started_idx
  ON tier1.reception_session (practice_id, started_at DESC);

-- One live session per channel key, so repeated turns of the same call
-- update one row instead of creating a session per utterance.
CREATE UNIQUE INDEX reception_session_channel_ref_unique
  ON tier1.reception_session (practice_id, channel, channel_ref)
  WHERE channel_ref IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Staged calendar actions (brief §4.1, Invariant #3: "reads are free, writes
-- are gated"). A write tool STAGES an action and returns a summary; nothing
-- reaches tier1.appointments until commit_action re-reads this row with
-- patient_confirmed. The split is structural on purpose — with one-step write
-- tools, a model that skipped the read-back would still have written.
-- ---------------------------------------------------------------------------
CREATE TABLE tier1.staged_action (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id       UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  session_id        UUID REFERENCES tier1.reception_session(id) ON DELETE CASCADE,
  kind              VARCHAR(16) NOT NULL
    CHECK (kind IN ('booking','reschedule','cancellation')),

  -- Everything the commit needs, captured AT STAGING TIME so the model
  -- cannot substitute different values between the read-back and the commit.
  payload           JSONB NOT NULL,

  -- The exact sentence read back to the patient — this is the audit record
  -- of what they actually agreed to.
  summary           TEXT NOT NULL,

  -- Bound to the caller so a staged action can never be committed from
  -- another conversation.
  patient_phone_hash CHAR(64) NOT NULL,

  committed_at      TIMESTAMPTZ,
  appointment_id    UUID REFERENCES tier1.appointments(id) ON DELETE SET NULL,
  expires_at        TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX staged_action_session_idx
  ON tier1.staged_action (session_id, created_at DESC);
