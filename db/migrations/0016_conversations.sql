-- ---------------------------------------------------------------------------
-- 0016: tier2.conversations (TASK-049) — WhatsApp/voice threads, per PRD
-- § Data Model. Message bodies are PHI-treated → tier2, RLS ENABLED+FORCED.
--
-- Thread key is (practice_id, patient_phone, channel): the inbound webhook
-- resolves the Twilio `To` sender to a practice via
-- tier1.practices.whatsapp_number BEFORE anything touches tier2, so the
-- practice side of the PRD's (practice_whatsapp_number, patient_phone) key
-- lands here already translated to practice_id.
--
-- Policies are PRACTICE-scoped only — no member/role clause. Reception is
-- practice-wide work: assistants read/answer threads, and the webhook/agent
-- path runs as a member-less SYSTEM context that sets app.practice_id alone
-- (src/lib/db/session.ts). No DELETE policy — thread history is retained
-- (erasure is the same break-glass procedure as the rest of tier2).
-- ---------------------------------------------------------------------------

CREATE TABLE tier2.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL,
  patient_phone VARCHAR(32) NOT NULL,         -- E.164, normalized at the boundary
  patient_id UUID REFERENCES tier2.patients(id),  -- linked once identified (TASK-051)
  channel VARCHAR(10) NOT NULL CHECK (channel IN ('whatsapp','voice')),
  messages JSONB NOT NULL DEFAULT '[]',       -- [{role, body, ts, twilioSid?}]
  state JSONB NOT NULL DEFAULT '{}',          -- agent conversation state machine
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One live thread per (practice, phone, channel) — the webhook upserts on
  -- this key, so concurrent first messages cannot fork the thread.
  CONSTRAINT conversations_thread_unique UNIQUE (practice_id, patient_phone, channel)
);

-- Reception inbox: newest-activity-first per practice.
CREATE INDEX conversations_practice_last_message_idx
  ON tier2.conversations (practice_id, last_message_at DESC);

CREATE TRIGGER conversations_set_updated_at
  BEFORE UPDATE ON tier2.conversations
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.conversations FORCE  ROW LEVEL SECURITY;

CREATE POLICY conversations_select_practice ON tier2.conversations
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

-- INSERT/UPDATE: practice-scoped, and linking a patient requires that the
-- patient is already visible to this practice (anti-claim guard, as on
-- consents/visits — a guessed patient UUID cannot be attached to a thread).
CREATE POLICY conversations_insert_practice ON tier2.conversations
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (patient_id IS NULL OR tier2.patient_visible(patient_id))
  );

CREATE POLICY conversations_update_practice ON tier2.conversations
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (patient_id IS NULL OR tier2.patient_visible(patient_id))
  );
