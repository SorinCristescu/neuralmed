-- 0071_kiosk.sql
--
-- W11 / spec Phase K: in-office kiosk hand-over.
-- Spec: docs/patient-record-implementation-en.md §3.9 (:657-679), §6.5 (:850-860),
-- §10.4 (:1094), Phase K gate (:1163).
--
-- ── §10.4: "KIOSK MODE IS THE SAME PORTAL, NARROWED" ───────────────────────
-- The kiosk runs the same forms, under the same rules, restricted to one
-- patient's pending assignments. So this migration adds NO new form mechanics
-- and NO new declaration path — it adds a SESSION, which is a narrowing.
--
-- Everything the kiosk can do, the portal could already do. The session's only
-- job is to say: this device, this patient, these assignments, until this
-- moment. A kiosk that could do something the portal cannot would be a second
-- write surface with its own guarantees to keep in step, which is exactly what
-- W2 and W10 spent their effort avoiding.
--
-- ── 🔴 THE ONE RULE THAT HAS NO PORTAL EQUIVALENT ──────────────────────────
-- §6.5: "Assisted completion by staff never applies to consent — the patient
-- acts personally, or the consent is collected on paper and attached."
--
-- On the portal this cannot arise: there is no staff member present. On a
-- kiosk it is the obvious shortcut — the queue is long, the patient is
-- struggling with the tablet, a receptionist taps the box "for" them. That is
-- not consent, and it is the failure mode the whole hand-over flow has to be
-- built to refuse.
--
-- It is enforced in tier2.form_assignment (below) rather than here, because
-- that is where completion is recorded and therefore where the refusal has to
-- bite. A session-level check would be advisory.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- tier1.kiosk_device — the device registry (§3.9 :657-664)
-- ---------------------------------------------------------------------------
-- tier1 and NOT tier2, deliberately: a device row carries no patient data at
-- all — a label, a token, a heartbeat. §3.9 says so in its own comment ("Tier
-- 1: no patient data on the device row itself"), and keeping it that way means
-- a compromised device registry leaks the existence of tablets, not people.
CREATE TABLE IF NOT EXISTS tier1.kiosk_device (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id   UUID NOT NULL REFERENCES tier1.practices(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,

  -- ⚠️ HASHED, never stored in the clear. A device token is a long-lived
  -- credential sitting on a tablet in a waiting room — the one credential in
  -- this product most likely to be physically stolen. Same discipline as the
  -- W9 invitation token.
  device_token_hash TEXT UNIQUE NOT NULL,

  last_seen_at  TIMESTAMPTZ,
  active        BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (practice_id, label)
);

CREATE INDEX IF NOT EXISTS kiosk_device_practice_idx
  ON tier1.kiosk_device (practice_id) WHERE active;

DROP TRIGGER IF EXISTS kiosk_device_set_updated_at ON tier1.kiosk_device;
CREATE TRIGGER kiosk_device_set_updated_at
  BEFORE UPDATE ON tier1.kiosk_device
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- ---------------------------------------------------------------------------
-- tier2.kiosk_session — one patient, one appointment, short-lived (§3.9)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.kiosk_session (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Opaque pointer to tier1.kiosk_device (the patient_ref pattern, 0015:8).
  device_ref     UUID NOT NULL,
  practice_id    UUID NOT NULL,
  patient_id     UUID NOT NULL REFERENCES tier2.patients(id) ON DELETE CASCADE,
  appointment_ref UUID,

  -- §6.5 step 1: a session is HANDED OVER by a named staff member. There is no
  -- self-service path — a kiosk session that opened itself would have no one
  -- accountable for having identified the patient holding the tablet.
  opened_by      UUID NOT NULL,

  started_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- 🔴 §6.5 step 3: "Hard timeout (expires_at)". NOT NULL — a session without
  -- an expiry is a tablet in a waiting room logged into a patient's record
  -- indefinitely, which is the single worst outcome this table can produce.
  expires_at     TIMESTAMPTZ NOT NULL,
  ended_at       TIMESTAMPTZ,
  end_reason     TEXT
    CHECK (end_reason IS NULL OR end_reason IN ('completed', 'timeout', 'staff_closed')),

  -- 🔴 §3.9: "exactly which form_assignments are exposed". The session carries
  -- the LIST, not a query — so what the device may show is fixed at hand-over
  -- and cannot widen if the patient's assignments change mid-session.
  assignments    UUID[] NOT NULL,

  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- An ended session says WHY. "Ended" with no reason cannot be told apart
  -- from a row someone half-updated.
  CONSTRAINT kiosk_session_end_is_explained CHECK (
    (ended_at IS NULL) = (end_reason IS NULL)
  ),
  -- A session that exposes nothing is a device handed over for no reason.
  CONSTRAINT kiosk_session_has_assignments CHECK (
    array_length(assignments, 1) >= 1
  ),
  CONSTRAINT kiosk_session_expires_after_start CHECK (expires_at > started_at)
);

CREATE INDEX IF NOT EXISTS kiosk_session_device_idx
  ON tier2.kiosk_session (device_ref, started_at DESC);
-- "Is this device currently live?" — the query every kiosk request runs.
CREATE INDEX IF NOT EXISTS kiosk_session_live_idx
  ON tier2.kiosk_session (device_ref) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS kiosk_session_patient_idx
  ON tier2.kiosk_session (patient_id, started_at DESC);

DROP TRIGGER IF EXISTS kiosk_session_set_updated_at ON tier2.kiosk_session;
CREATE TRIGGER kiosk_session_set_updated_at
  BEFORE UPDATE ON tier2.kiosk_session
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

-- 🔴 ONE LIVE SESSION PER DEVICE. Two open sessions on one tablet means the
-- previous patient's forms are still reachable when the next patient is handed
-- the device — §6.5 step 4's "the device returns to a neutral screen with no
-- patient data", violated by construction rather than by a bug. A partial
-- unique index makes the second one impossible.
CREATE UNIQUE INDEX IF NOT EXISTS kiosk_session_one_live_per_device
  ON tier2.kiosk_session (device_ref) WHERE ended_at IS NULL;

ALTER TABLE tier2.kiosk_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.kiosk_session FORCE  ROW LEVEL SECURITY;

-- Practice-scoped: the front desk opens and closes sessions, and that is
-- assistant/receptionist work (the same reasoning as W9's form_assignment).
DROP POLICY IF EXISTS kiosk_session_select ON tier2.kiosk_session;
CREATE POLICY kiosk_session_select ON tier2.kiosk_session
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

DROP POLICY IF EXISTS kiosk_session_insert ON tier2.kiosk_session;
CREATE POLICY kiosk_session_insert ON tier2.kiosk_session
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS kiosk_session_update ON tier2.kiosk_session;
CREATE POLICY kiosk_session_update ON tier2.kiosk_session
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- ⚠️ NO PORTAL POLICY. A patient's own portal session must not be able to read
-- or create kiosk sessions: the kiosk is a STAFF hand-over, and a patient who
-- could open one would be self-certifying that a staff member identified them.
-- Absence is the enforcement, exactly as in 0070.

GRANT SELECT, INSERT, UPDATE ON tier2.kiosk_session TO tier2_worker;

-- ---------------------------------------------------------------------------
-- 🔴 "Assisted completion by staff never applies to consent" (§6.5)
-- ---------------------------------------------------------------------------
-- The rule the kiosk exists to be careful about, enforced where completion is
-- RECORDED rather than where the session is opened — a session-level check
-- would be advisory, and this one must bite.
--
-- W9's form_assignment already requires a completed row to name completed_by
-- ('patient' | 'guardian' | 'staff') and a channel. This adds: if the
-- assignment is a CONSENT, completed_by may not be 'staff'.
--
-- The practical shape this refuses: a long queue, a patient struggling with
-- the tablet, and a receptionist tapping the box "for" them. The alternative
-- §6.5 gives is explicit — "the patient acts personally, or the consent is
-- collected on paper and attached" — so refusing here does not block the
-- practice, it routes them to the lawful path.
--
-- `is_consent` is denormalised onto the assignment rather than joined from the
-- template, because a CHECK constraint cannot see another table. It is set by
-- the assignment engine from the template kind.
ALTER TABLE tier2.form_assignment
  ADD COLUMN IF NOT EXISTS is_consent BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE tier2.form_assignment
  DROP CONSTRAINT IF EXISTS form_assignment_consent_never_staff_assisted;
ALTER TABLE tier2.form_assignment
  ADD CONSTRAINT form_assignment_consent_never_staff_assisted CHECK (
    NOT is_consent
    OR completed_by IS NULL
    OR completed_by <> 'staff'
  );

-- Also: a consent completed on a kiosk is still consent (§6.5's closing
-- paragraph) — the full text is shown and the patient acts. Nothing needs
-- enforcing for that beyond the rule above; it is recorded by the ordinary
-- channel column ('kiosk'), which is what makes the circumstance auditable.

-- ---------------------------------------------------------------------------
-- The session's own view of what it may expose
-- ---------------------------------------------------------------------------
-- §6.5 step 2: "The device shows ONLY the pending form_assignments for that
-- session — nothing else in the platform."
--
-- Enforced in the application (features/kiosk/server/session.ts) by reading
-- assignments through the session's own `assignments` array, never by a
-- patient-wide query. The array is the allow-list; there is deliberately no
-- view or function here that would let a caller ask "all assignments for this
-- patient" and get a kiosk-shaped answer.
