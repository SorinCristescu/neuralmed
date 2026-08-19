-- 0069_onboarding_assignment.sql
--
-- W9 / spec Phase I: onboarding and form assignment.
-- Spec: docs/patient-record-implementation-en.md §3.9 (:615-654), §6 (:798-860),
-- Phase I gate (:1157). Absorbs audit finding X-4.
--
-- ── WHAT X-4 WAS, AND WHY A TABLE FIXES IT ─────────────────────────────────
-- Intake tokens are issued on the WhatsApp/voice path ONLY
-- (reception/server/messages.ts:328 ← agent.ts:431,782). A staff-booked or
-- assistant-booked appointment therefore silently never receives one, and
-- pendingIntakeUrl (inngest/send-reminders.ts:121-122) can only ever fire for
-- reception bookings. Nothing errors; the patient simply never gets a form.
--
-- The fix is not "call createIntakeToken from two more places" — that is the
-- same bug with more call sites, and the next booking channel reintroduces it.
-- tier2.form_assignment makes "what does this patient owe for this
-- appointment" a ROW rather than a side effect of the channel that happened to
-- book it. The engine runs inside bookAppointmentForContext, the single write
-- funnel all three policy layers already call (schedule/server/actions.ts:57,
-- reception/server/staging.ts:196, assistant/server/confirmActions.ts:85), so
-- a new channel inherits it by construction.
--
-- ── WHY tier2 AND NOT tier1 ────────────────────────────────────────────────
-- Both tables carry PHI. patient_invitation holds a phone and an email against
-- a named patient; form_assignment states which consents and clinical
-- questionnaires a specific person owes, which is itself health-adjacent
-- information — "this patient has been assigned the allergy and medication
-- forms" tells you something about them. tier1 has RLS but is not FORCE-scoped
-- and the worker role sees all rows (0015:9); neither belongs there.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- tier2.patient_invitation — the single-use link (§3.9 :615-631, §6.2)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.patient_invitation (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Nullable: §6.1 creates a PROVISIONAL patient row at booking, but an
  -- invitation may be issued before the row exists in edge flows.
  patient_id         UUID REFERENCES tier2.patients(id) ON DELETE CASCADE,
  practice_id        UUID NOT NULL,
  -- Opaque pointer to tier1.appointments (the patient_ref pattern, 0015:8).
  appointment_ref    UUID,

  -- §6.2: "At booking the reception agent collects only phone and email —
  -- enough to reach the patient. Everything else the patient enters
  -- themselves, in the portal, where the controlled lists and validation
  -- live." Nothing else is collected here, and that is §6.6's privacy line.
  phone              TEXT,
  email              TEXT,

  -- 🔴 Single-use and expiring (§6.6): "An invitation token grants access to
  -- the invited person's own record only, expires, and is single-use."
  -- Stored HASHED, never in the clear — the same discipline the intake tokens
  -- would want: a database leak must not hand over live invitation links.
  token_hash         TEXT UNIQUE NOT NULL,
  channels           TEXT[] NOT NULL DEFAULT '{}',
  sent_at            TIMESTAMPTZ,
  resent_count       INTEGER NOT NULL DEFAULT 0,
  opened_at          TIMESTAMPTZ,
  account_created_at TIMESTAMPTZ,
  expires_at         TIMESTAMPTZ NOT NULL,
  status             TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'opened', 'completed', 'expired', 'revoked')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- §6.2 sends on BOTH WhatsApp and email. An invitation with no channel could
  -- never have been delivered, so it is not a state worth being able to store.
  CONSTRAINT patient_invitation_has_channel CHECK (
    sent_at IS NULL OR array_length(channels, 1) >= 1
  ),
  -- A channel is only usable if the address for it was collected.
  CONSTRAINT patient_invitation_channel_has_address CHECK (
    NOT ('whatsapp' = ANY(channels)) OR phone IS NOT NULL
  ),
  CONSTRAINT patient_invitation_email_has_address CHECK (
    NOT ('email' = ANY(channels)) OR email IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS patient_invitation_practice_idx
  ON tier2.patient_invitation (practice_id, created_at DESC);
CREATE INDEX IF NOT EXISTS patient_invitation_appointment_idx
  ON tier2.patient_invitation (appointment_ref);

DROP TRIGGER IF EXISTS patient_invitation_set_updated_at ON tier2.patient_invitation;
CREATE TRIGGER patient_invitation_set_updated_at
  BEFORE UPDATE ON tier2.patient_invitation
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

-- ---------------------------------------------------------------------------
-- tier2.form_assignment — what this patient owes, and WHY (§3.9 :634-654)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.form_assignment (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id            UUID NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  practice_id           UUID NOT NULL,
  appointment_ref       UUID,

  -- Opaque pointer to tier1.form_templates. No cross-schema FK (0015:8), and
  -- the VERSION is pinned so an assignment survives the practice publishing a
  -- new version mid-flight — the patient completes what they were assigned.
  form_template_ref     UUID NOT NULL,
  form_template_version INTEGER NOT NULL,

  required              BOOLEAN NOT NULL DEFAULT true,

  -- §6.4's rule table, one value per rule. Storing the REASON is what makes
  -- the engine auditable: a practice can ask "why is this patient being asked
  -- for a consent form" and get an answer rather than a guess.
  reason                TEXT NOT NULL CHECK (reason IN (
    'new_patient',         -- no account / first contact
    'consent_missing',
    'consent_expired',     -- superseded by a newer version
    'first_visit',         -- allergies, medication, history, risk factors
    'visit_type',          -- this visit type's intake
    'specialty_intake',
    'periodic_update',     -- cumulative data past the refresh interval
    'guardian_declaration' -- minor patient
  )),

  status                TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'expired', 'waived')),

  -- 🔴 §6.4's last rule: recording consent is "assigned but marked IN-OFFICE
  -- ONLY (Law 46/2003 — collected at the visit, not remotely)". A column, not
  -- a convention: a remote channel cannot complete one, and the check below
  -- makes that unrepresentable rather than merely discouraged.
  in_office_only        BOOLEAN NOT NULL DEFAULT false,

  channel               TEXT
    CHECK (channel IS NULL OR channel IN ('portal', 'kiosk', 'staff_assisted')),
  assigned_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_at                TIMESTAMPTZ,
  completed_at          TIMESTAMPTZ,
  completed_by          TEXT
    CHECK (completed_by IS NULL OR completed_by IN ('patient', 'guardian', 'staff')),
  waived_by             UUID,
  waive_reason          TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- One assignment per (appointment, template, reason). Re-running the engine
  -- on a reschedule must not duplicate what the patient already owes.
  UNIQUE (appointment_ref, form_template_ref, reason),

  -- 🔴 The in-office rule, enforced. A recording consent completed through the
  -- portal is exactly what Law 46/2003 forbids.
  CONSTRAINT form_assignment_in_office_channel CHECK (
    NOT in_office_only
    OR channel IS NULL
    OR channel IN ('kiosk', 'staff_assisted')
  ),
  -- A completed assignment records WHO completed it. §6.5: staff-assisted
  -- completion "must be recorded, not hidden".
  CONSTRAINT form_assignment_completion_is_attributed CHECK (
    status <> 'completed'
    OR (completed_at IS NOT NULL AND completed_by IS NOT NULL AND channel IS NOT NULL)
  ),
  -- A waiver names a person and a reason, or it is not a waiver.
  CONSTRAINT form_assignment_waiver_is_justified CHECK (
    status <> 'waived'
    OR (waived_by IS NOT NULL AND waive_reason IS NOT NULL
        AND length(btrim(waive_reason)) > 0)
  )
);

-- §3.9's own index: the front-desk readiness view asks "what is still
-- outstanding for today's appointments".
CREATE INDEX IF NOT EXISTS form_assignment_pending_idx
  ON tier2.form_assignment (appointment_ref) WHERE status <> 'completed';
CREATE INDEX IF NOT EXISTS form_assignment_patient_idx
  ON tier2.form_assignment (patient_id, assigned_at DESC);

DROP TRIGGER IF EXISTS form_assignment_set_updated_at ON tier2.form_assignment;
CREATE TRIGGER form_assignment_set_updated_at
  BEFORE UPDATE ON tier2.form_assignment
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS — practice-scoped, not physician-scoped
-- ---------------------------------------------------------------------------
-- Deliberately WIDER than clinical content. §6.4: "the assignment status is
-- visible to the front desk on the day's schedule: who is ready, who is not."
-- That is the assistant's and receptionist's job, so scoping these to the
-- treating physician would break the workflow the tables exist to support.
--
-- What they carry justifies it: an assignment names a FORM, never an answer.
-- The answers live in tier2.intake_responses and tier2.consents, which keep
-- their own narrower policies.
ALTER TABLE tier2.patient_invitation ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.patient_invitation FORCE  ROW LEVEL SECURITY;
ALTER TABLE tier2.form_assignment    ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.form_assignment    FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS patient_invitation_select ON tier2.patient_invitation;
CREATE POLICY patient_invitation_select ON tier2.patient_invitation
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

DROP POLICY IF EXISTS patient_invitation_insert ON tier2.patient_invitation;
CREATE POLICY patient_invitation_insert ON tier2.patient_invitation
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    -- The anti-claim guard: an invitation for a patient this practice cannot
    -- already see would GRANT visibility rather than record it.
    AND (patient_id IS NULL OR tier2.patient_visible(patient_id))
  );

DROP POLICY IF EXISTS patient_invitation_update ON tier2.patient_invitation;
CREATE POLICY patient_invitation_update ON tier2.patient_invitation
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

DROP POLICY IF EXISTS form_assignment_select ON tier2.form_assignment;
CREATE POLICY form_assignment_select ON tier2.form_assignment
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

DROP POLICY IF EXISTS form_assignment_insert ON tier2.form_assignment;
CREATE POLICY form_assignment_insert ON tier2.form_assignment
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS form_assignment_update ON tier2.form_assignment;
CREATE POLICY form_assignment_update ON tier2.form_assignment
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- The patient's own view of what they owe (0046 pattern, set-returning fn).
-- SELECT only: a patient sees their assignments; completing one goes through
-- the form submission path, which has its own guards.
DROP POLICY IF EXISTS form_assignment_select_portal ON tier2.form_assignment;
CREATE POLICY form_assignment_select_portal ON tier2.form_assignment
  FOR SELECT TO tier2_worker
  USING (patient_id IN (SELECT tier2.portal_patient_ids()));

GRANT SELECT, INSERT, UPDATE ON tier2.patient_invitation TO tier2_worker;
GRANT SELECT, INSERT, UPDATE ON tier2.form_assignment    TO tier2_worker;
