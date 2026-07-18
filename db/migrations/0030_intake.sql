-- Pre-visit intake (TASK-055). Single-use token per appointment lives in
-- tier1 (the token + binding is non-PHI); the submitted answers are patient
-- health data (PHI) and live in tier2 under forced RLS. A public,
-- unauthenticated page validates the token and writes the response through the
-- audited SYSTEM context (like the reception webhook) — no member, practice
-- resolved from the token's appointment.

-- ── tier1: single-use intake token ──────────────────────────────────────────
CREATE TABLE tier1.intake_tokens (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token               TEXT NOT NULL UNIQUE,
  appointment_id      UUID NOT NULL REFERENCES tier1.appointments(id) ON DELETE CASCADE,
  template_version_id UUID NOT NULL REFERENCES tier1.form_template_versions(id),
  expires_at          TIMESTAMPTZ NOT NULL,
  used_at             TIMESTAMPTZ,                 -- single-use: set on submit
  attempts            INTEGER NOT NULL DEFAULT 0,  -- rate limit (5/token)
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One live token per appointment (re-issuing overwrites).
CREATE UNIQUE INDEX intake_tokens_appointment_idx ON tier1.intake_tokens (appointment_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON tier1.intake_tokens TO tier1_worker;

-- ── tier2: intake responses (PHI) ───────────────────────────────────────────
CREATE TABLE tier2.intake_responses (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id         UUID NOT NULL,
  appointment_ref     UUID NOT NULL,               -- opaque tier1.appointments.id (no cross-schema FK)
  template_version_id UUID NOT NULL,
  responses           JSONB NOT NULL,
  submitted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One intake response per appointment (a resubmit is blocked here and by the
  -- token's single-use flag).
  CONSTRAINT intake_responses_appointment_unique UNIQUE (practice_id, appointment_ref)
);

CREATE TRIGGER intake_responses_set_updated_at
  BEFORE UPDATE ON tier2.intake_responses
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

ALTER TABLE tier2.intake_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.intake_responses FORCE  ROW LEVEL SECURITY;

-- Practice-scoped, member-less (the intake is practice reception work, and the
-- submit happens under the system context) — mirrors tier2.conversations.
CREATE POLICY intake_responses_select_practice ON tier2.intake_responses
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

CREATE POLICY intake_responses_insert_practice ON tier2.intake_responses
  FOR INSERT TO tier2_worker
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);
-- No UPDATE/DELETE policy: intake responses are append-only.

GRANT SELECT, INSERT ON tier2.intake_responses TO tier2_worker;
