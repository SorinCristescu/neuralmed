import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";

import { practiceOfKey } from "@/features/onboarding/access-key-code";
import { runWithAuditedSystemContext } from "@/lib/db/session";

// Access keys (0102, plan Pas 6): several ways to present ONE invitation, each
// with its own lifetime, none killing the others.
//
//   message: the link or QR in an e-mail or WhatsApp; lives as long as the
//            invitation. A resend adds a key, so the previous message keeps
//            working (before 0102 every send rotated the only secret).
//   screen:  the QR the front desk shows; 10 minutes, used once. A phone that
//            opens it is handed its own message key (exchangeScreenKey); a
//            tablet that scans it opens the patient's session.
//
// Keys are `<practiceId>.<secret>` and only their SHA-256 is stored: the
// plaintext exists only in the send, as for the invitation's own token.
//
// Links sent before 0102 carry the invitation's token_hash and keep working
// until their invitation expires (purpose "legacy" below).

export type KeyPurpose = "message" | "screen";
export const SCREEN_KEY_MINUTES = 10;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const hashKey = (key: string) =>
  createHash("sha256").update(key).digest("hex");

export type KeyedInvitation = {
  id: string;
  practice_id: string;
  patient_id: string | null;
  appointment_ref: string | null;
  expires_at: string;
  status: string;
  key: {
    id: string | null;
    purpose: KeyPurpose | "legacy";
    /** For a screen key: the staff member who showed it. */
    createdBy: string | null;
  };
};

export type KeyFailure = {
  reason: "invalid" | "expired" | "completed" | "revoked" | "used";
};

/**
 * A new key for a live invitation, returned in the clear exactly once, or
 * null when the invitation is no longer usable.
 */
export async function mintAccessKey(input: {
  practiceId: string;
  invitationId: string;
  purpose: KeyPurpose;
  createdBy?: string | null;
}): Promise<{ id: string; key: string; expiresAt: Date } | null> {
  const key = `${input.practiceId}.${randomBytes(32).toString("base64url")}`;
  const lifetime =
    input.purpose === "screen"
      ? sql`least(now() + make_interval(mins => ${SCREEN_KEY_MINUTES}), i.expires_at)`
      : sql`i.expires_at`;
  const rows = await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "invitation.write",
      resourceTable: "tier2.form_access_key",
      resourceId: input.invitationId,
    },
    async (tx) =>
      (await tx.execute(sql`
        insert into tier2.form_access_key
          (practice_id, invitation_id, purpose, key_hash, expires_at, created_by)
        select i.practice_id, i.id, ${input.purpose}, ${hashKey(key)}, ${lifetime},
               ${input.createdBy ?? null}::uuid
        from tier2.patient_invitation i
        where i.id = ${input.invitationId}
          and i.practice_id = ${input.practiceId}
          and i.status in ('sent', 'opened')
          and i.expires_at > now()
        returning id, expires_at
      `)) as unknown as { id: string; expires_at: string | Date }[],
  );
  return rows[0]
    ? { id: rows[0].id, key, expiresAt: new Date(rows[0].expires_at) }
    : null;
}

/**
 * The invitation a key opens, or why it does not.
 *
 * ⚠️ Liveness is re-derived on every read, never trusted from `status`: a
 * sweeper that has not run yet must not stand between an expired key and a
 * patient's record (the kiosk precedent, session.ts).
 */
export async function lookupAccessKey(
  key: string,
): Promise<KeyedInvitation | KeyFailure> {
  if (!key || key.length > 200) return { reason: "invalid" };
  const practiceId = practiceOfKey(key);
  if (!UUID_RE.test(practiceId)) return { reason: "invalid" };
  const h = hashKey(key);

  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "invitation.read", resourceTable: "tier2.patient_invitation" },
    async (tx) =>
      (await tx.execute(sql`
        select i.id, i.practice_id, i.patient_id, i.appointment_ref, i.expires_at, i.status,
               k.id as key_id, k.purpose, k.expires_at as key_expires_at,
               k.used_at, k.revoked_at, k.created_by
        from tier2.form_access_key k
        join tier2.patient_invitation i on i.id = k.invitation_id
        where k.key_hash = ${h}
        union all
        select i.id, i.practice_id, i.patient_id, i.appointment_ref, i.expires_at, i.status,
               null, 'legacy', null, null, null, null
        from tier2.patient_invitation i
        where i.token_hash = ${h}
        limit 1
      `)) as unknown as {
        id: string;
        practice_id: string;
        patient_id: string | null;
        appointment_ref: string | null;
        expires_at: string;
        status: string;
        key_id: string | null;
        purpose: KeyPurpose | "legacy";
        key_expires_at: string | null;
        used_at: string | null;
        revoked_at: string | null;
        created_by: string | null;
      }[],
  );

  const row = rows[0];
  if (!row) return { reason: "invalid" };
  if (row.status === "revoked" || row.revoked_at) return { reason: "revoked" };
  if (row.status === "completed") return { reason: "completed" };
  const now = Date.now();
  if (new Date(row.expires_at).getTime() < now) return { reason: "expired" };
  if (row.key_expires_at && new Date(row.key_expires_at).getTime() < now) {
    return { reason: "expired" };
  }
  if (row.purpose === "screen" && row.used_at) return { reason: "used" };
  return {
    id: row.id,
    practice_id: row.practice_id,
    patient_id: row.patient_id,
    appointment_ref: row.appointment_ref,
    expires_at: row.expires_at,
    status: row.status,
    key: { id: row.key_id, purpose: row.purpose, createdBy: row.created_by },
  };
}

/**
 * Mark a screen key used. Atomic: of two devices scanning the same code at
 * once, exactly one wins.
 */
export async function consumeScreenKey(
  practiceId: string,
  keyId: string,
): Promise<boolean> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    {
      action: "invitation.write",
      resourceTable: "tier2.form_access_key",
      resourceId: keyId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.form_access_key
        set used_at = now()
        where id = ${keyId}
          and purpose = 'screen'
          and used_at is null
          and revoked_at is null
          and expires_at > now()
        returning id
      `)) as unknown as { id: string }[],
  );
  return rows.length > 0;
}

/**
 * A phone opened the front desk's screen QR: the 10-minute code is spent and
 * the phone gets its own key, valid as long as the invitation, so the patient
 * can finish later. Null when the key is not a live, unused screen key.
 */
export async function exchangeScreenKey(key: string): Promise<string | null> {
  const found = await lookupAccessKey(key);
  if ("reason" in found || found.key.purpose !== "screen" || !found.key.id) {
    return null;
  }
  if (!(await consumeScreenKey(found.practice_id, found.key.id))) return null;
  const minted = await mintAccessKey({
    practiceId: found.practice_id,
    invitationId: found.id,
    purpose: "message",
  });
  return minted?.key ?? null;
}

/** Close a key that reached nobody (a send that failed on every channel). */
export async function revokeAccessKey(practiceId: string, keyId: string): Promise<void> {
  await runWithAuditedSystemContext(
    practiceId,
    {
      action: "invitation.write",
      resourceTable: "tier2.form_access_key",
      resourceId: keyId,
    },
    (tx) =>
      tx.execute(sql`
        update tier2.form_access_key set revoked_at = now()
        where id = ${keyId} and revoked_at is null
      `),
  );
}
