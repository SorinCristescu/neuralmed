-- 0102: several access keys per invitation (docs/plans/formulare-pacient-e2e.md, Pas 6).
--
-- Until now an invitation had ONE secret (patient_invitation.token_hash) and
-- every send rotated it: a WhatsApp reminder after the e-mail killed the
-- e-mail's link, and a QR shown at the front desk would have killed both.
--
-- A key is a way to PRESENT the same invitation, with its own lifetime:
--   * message — a link or QR sent by e-mail or WhatsApp; lives as long as the
--     invitation (its expires_at);
--   * screen  — the QR the front desk shows on its screen; 10 minutes, used
--     once (a tablet scan or a phone opening it marks it used).
-- A new way to reach the forms (SMS, printed QR, …) is a new purpose, not a
-- new flow: the screens, the validation and the writes stay the same.
--
-- Only the SHA-256 of a key is stored, as for the invitation: a database leak
-- must not hand over live links. The plaintext exists only in the send.
--
-- patient_invitation.token_hash stays: links already sent keep working until
-- their invitation expires. New sends write keys here and leave it alone.

CREATE TABLE IF NOT EXISTS tier2.form_access_key (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id    UUID NOT NULL,
  invitation_id  UUID NOT NULL REFERENCES tier2.patient_invitation(id) ON DELETE CASCADE,
  purpose        TEXT NOT NULL CHECK (purpose IN ('message', 'screen')),
  key_hash       TEXT NOT NULL UNIQUE,
  expires_at     TIMESTAMPTZ NOT NULL,
  used_at        TIMESTAMPTZ,
  revoked_at     TIMESTAMPTZ,
  -- Who put a screen key on screen (tier1 member id, no cross-schema FK).
  -- NULL for keys the sender mints.
  created_by     UUID,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- A screen key is short-lived by construction, not by convention.
  CONSTRAINT form_access_key_screen_is_short CHECK (
    purpose <> 'screen' OR expires_at <= created_at + INTERVAL '15 minutes'
  )
);

CREATE INDEX IF NOT EXISTS form_access_key_invitation_idx
  ON tier2.form_access_key (invitation_id);

-- Same scope as the invitation it presents: the practice's own rows.
ALTER TABLE tier2.form_access_key ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.form_access_key FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS form_access_key_select ON tier2.form_access_key;
CREATE POLICY form_access_key_select ON tier2.form_access_key
  FOR SELECT TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- A key can only be minted for an invitation of the same practice.
DROP POLICY IF EXISTS form_access_key_insert ON tier2.form_access_key;
CREATE POLICY form_access_key_insert ON tier2.form_access_key
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM tier2.patient_invitation i
      WHERE i.id = invitation_id AND i.practice_id = form_access_key.practice_id
    )
  );

DROP POLICY IF EXISTS form_access_key_update ON tier2.form_access_key;
CREATE POLICY form_access_key_update ON tier2.form_access_key
  FOR UPDATE TO tier2_worker
  USING (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid)
  WITH CHECK (practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid);

-- No DELETE: a key is revoked (revoked_at), and goes with its invitation.
GRANT SELECT, INSERT, UPDATE ON tier2.form_access_key TO tier2_worker;

-- A tablet session opened by SCANNING a key (the QR in the e-mail, or the one
-- the front desk shows) has no staff member handing the tablet over. The key
-- is the credential, as on the patient's phone: possession of it is what the
-- link already trusts. The session names the key instead, so it stays
-- attributable: for a screen key, the key names who showed it (created_by,
-- copied to opened_by); for an e-mailed key, the patient brought it.
ALTER TABLE tier2.kiosk_session
  ADD COLUMN IF NOT EXISTS access_key_ref UUID REFERENCES tier2.form_access_key(id);
ALTER TABLE tier2.kiosk_session ALTER COLUMN opened_by DROP NOT NULL;
ALTER TABLE tier2.kiosk_session DROP CONSTRAINT IF EXISTS kiosk_session_is_attributed;
ALTER TABLE tier2.kiosk_session ADD CONSTRAINT kiosk_session_is_attributed CHECK (
  opened_by IS NOT NULL OR access_key_ref IS NOT NULL
);
