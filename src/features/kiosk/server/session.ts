import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import {
  loadAssignment,
  persistAssignmentAnswers,
} from "@/features/onboarding/server/assignment-submit";
import {
  consentKindForTemplate,
  recordConsent,
} from "@/features/onboarding/server/consent-record";
import { consentSignerFor, guardianDeclaration, type ConsentSigner } from "@/features/patients/consentSigner";
import { messageSubject } from "@/features/patients/messageSubject";
import { readConsentSigner } from "@/features/patients/server/messageSubject";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedPracticeContext,
  runWithAuditedSystemContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { kioskDevice } from "@/lib/db/tier1/schema";

// Kiosk hand-over (W11, spec §6.5, §10.4).
//
// §10.4: "Kiosk mode is the same portal, NARROWED." So this module adds no
// form mechanics and no declaration path. It does one thing: bound what a
// device may show, to whom, and for how long.
//
// ── THE ALLOW-LIST IS A STORED ARRAY, NOT A QUERY ──────────────────────────
// §3.9 says the session records "exactly which form_assignments are exposed",
// and the shape matters. The tempting implementation reads the patient's
// pending assignments live:
//
//     select * from form_assignment where patient_id = $1 and status = 'pending'
//
// which silently WIDENS mid-session: the engine re-runs before the visit
// (§6.4 runs it on a schedule), adds an assignment, and a tablet already in a
// patient's hands starts showing a form the staff member never handed over.
// The stored array cannot widen. Every read below intersects with it.
//
// ── EXPIRY IS CHECKED ON READ, NEVER ASSUMED ───────────────────────────────
// A cron that closes stale sessions is a good idea and is not a guarantee — it
// can be late, wedged, or not deployed. Every function here re-derives
// liveness from expires_at at the moment it runs, so a session is dead the
// instant it should be, whether or not anything has swept it.

const DEFAULT_SESSION_MINUTES = 30;
const INACTIVITY_LOCK_MINUTES = 5;

export type KioskFailure = {
  /** UNAVAILABLE: retryable (the record could not be read just now). */
  code: "GONE" | "VALIDATION" | "EXPIRED" | "FORBIDDEN" | "UNAVAILABLE";
  message: string;
};

const fail = (code: KioskFailure["code"], message: string) =>
  ({ ok: false as const, error: { code, message } });

// ---------------------------------------------------------------------------
// Devices (tier1 — no patient data)
// ---------------------------------------------------------------------------

/**
 * Register a tablet. Returns the token ONCE; only its hash is stored.
 *
 * ⚠️ A device token is a long-lived credential sitting on a tablet in a
 * waiting room — the credential in this product most likely to be physically
 * stolen. Storing it hashed means a leaked registry yields the existence of
 * tablets, not access to them.
 */
export async function registerDevice(
  ctx: PracticeContext,
  input: { label: string },
): Promise<{ ok: true; deviceId: string; token: string } | { ok: false; error: KioskFailure }> {
  const label = input.label.trim();
  if (label === "") return fail("VALIDATION", "Numele dispozitivului este obligatoriu.");

  const token = randomBytes(32).toString("base64url");
  const [row] = await db1
    .insert(kioskDevice)
    .values({
      practiceId: ctx.practiceId,
      label,
      deviceTokenHash: createHash("sha256").update(token).digest("hex"),
    })
    .returning({ id: kioskDevice.id });
  return { ok: true, deviceId: row.id, token };
}

export type KioskDeviceRow = {
  id: string;
  label: string;
  lastSeenAt: string | null;
  active: boolean;
  /** A live, unexpired session — the device is currently with a patient. */
  inUse: boolean;
};

/**
 * The practice's tablets.
 *
 * ⚠️ WITHOUT THIS THE STOLEN-TABLET STORY HAS NO ENDING. registerDevice
 * existed; nothing listed or revoked. `lastSeenAt` is the operational half —
 * a tablet that stopped calling home is the first sign one has walked out of
 * the waiting room, and nobody can notice what they cannot see.
 */
export async function listDevices(
  ctx: PracticeContext,
): Promise<KioskDeviceRow[]> {
  const rows = await db1
    .select({
      id: kioskDevice.id,
      label: kioskDevice.label,
      lastSeenAt: kioskDevice.lastSeenAt,
      active: kioskDevice.active,
    })
    .from(kioskDevice)
    .where(eq(kioskDevice.practiceId, ctx.practiceId))
    .orderBy(kioskDevice.label);
  if (rows.length === 0) return [];

  // Which of them currently hold a live session — liveness re-derived from
  // expires_at, never from ended_at alone.
  const live = await runWithAuditedSystemContext(
    ctx.practiceId,
    { action: "kiosk_session.read", resourceTable: "tier2.kiosk_session" },
    async (tx) =>
      (await tx.execute(sql`
        select device_ref from tier2.kiosk_session
        where practice_id = ${ctx.practiceId}
          and ended_at is null and expires_at > now()
      `)) as unknown as { device_ref: string }[],
  ).catch(() => []);
  const busy = new Set((live ?? []).map((r) => r.device_ref));

  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    lastSeenAt: r.lastSeenAt ? new Date(r.lastSeenAt).toISOString() : null,
    active: r.active,
    inUse: busy.has(r.id),
  }));
}

/**
 * Revoke a device — the answer to "the tablet is gone".
 *
 * ⚠️ TWO ACTS, NOT ONE. Deactivating stops deviceForToken resolving the
 * cookie, so the tablet can never start another session. But a session already
 * OPEN would keep serving until its hard timeout, so it is closed here too.
 * Revoking a stolen device and leaving a patient's forms on its screen for
 * another 25 minutes is not revoking it.
 */
export async function revokeDevice(
  ctx: PracticeContext,
  deviceId: string,
): Promise<{ ok: boolean }> {
  const updated = await db1
    .update(kioskDevice)
    .set({ active: false })
    .where(
      and(eq(kioskDevice.id, deviceId), eq(kioskDevice.practiceId, ctx.practiceId)),
    )
    .returning({ id: kioskDevice.id });
  if (updated.length === 0) return { ok: false };

  await runWithAuditedSystemContext(
    ctx.practiceId,
    {
      action: "kiosk_session.write",
      resourceTable: "tier2.kiosk_session",
      resourceId: deviceId,
    },
    (tx) =>
      tx.execute(sql`
        update tier2.kiosk_session
        set ended_at = now(), end_reason = 'staff_closed'
        where device_ref = ${deviceId} and ended_at is null
      `),
  ).catch(() => undefined);

  return { ok: true };
}

/** Resolve a presented device token to an active device. */
export async function deviceForToken(
  token: string,
): Promise<{ id: string; practiceId: string } | null> {
  const hash = createHash("sha256").update(token).digest("hex");
  const [row] = await db1
    .select({ id: kioskDevice.id, practiceId: kioskDevice.practiceId })
    .from(kioskDevice)
    .where(and(eq(kioskDevice.deviceTokenHash, hash), eq(kioskDevice.active, true)))
    .limit(1);
  if (!row) return null;
  await db1
    .update(kioskDevice)
    .set({ lastSeenAt: new Date() })
    .where(eq(kioskDevice.id, row.id));
  return row;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export type KioskSessionView = {
  sessionId: string;
  patientId: string;
  expiresAt: string;
  /** The assignments this session may show. Never widens. */
  assignmentIds: string[];
};

/**
 * Hand the device to a patient (§6.5 step 1).
 *
 * The staff member is named (`opened_by`) because someone has to be
 * accountable for having identified the person now holding the tablet. A
 * session opened by a scan names the scanned key instead (openSessionFromKey);
 * 0102 refuses a session that names neither.
 *
 * ⚠️ Closes any live session on the device FIRST. §6.5 step 4 requires the
 * device to return to a neutral screen between patients; the 0071 partial
 * unique index would refuse a second live session anyway, but failing the
 * hand-over would leave the previous patient's forms on screen — which is the
 * outcome the rule exists to prevent. Closing is the correct resolution.
 */
export async function openSession(
  ctx: PracticeContext,
  input: { deviceId: string; patientId: string; appointmentId?: string | null },
): Promise<{ ok: true; session: KioskSessionView } | { ok: false; error: KioskFailure }> {
  if (!(await deviceIsActiveIn(input.deviceId, ctx.practiceId))) {
    return fail("GONE", "Dispozitivul nu există în acest cabinet.");
  }

  const result = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "kiosk_session.write",
      resourceTable: "tier2.kiosk_session",
      patientId: input.patientId,
    },
    (tx) =>
      insertSession(tx, {
        deviceId: input.deviceId,
        practiceId: ctx.practiceId,
        patientId: input.patientId,
        appointmentId: input.appointmentId ?? null,
        openedBy: ctx.memberId,
        accessKeyRef: null,
      }),
  );

  if (!result) {
    return fail("VALIDATION", "Pacientul nu are formulare de completat.");
  }
  return { ok: true, session: result };
}

type Tx = Parameters<Parameters<typeof runWithAuditedSystemContext>[2]>[0];

/**
 * The one place a session row is written, for a hand-over and for a scan.
 * Closes the device's live session first (openSession explains why), then
 * fixes the allow-list: only what is genuinely outstanding for THIS
 * appointment. Null when nothing is.
 */
async function insertSession(
  tx: Tx,
  input: {
    deviceId: string;
    practiceId: string;
    patientId: string;
    appointmentId: string | null;
    openedBy: string | null;
    accessKeyRef: string | null;
  },
): Promise<KioskSessionView | null> {
  await tx.execute(sql`
    update tier2.kiosk_session
    set ended_at = now(), end_reason = 'staff_closed'
    where device_ref = ${input.deviceId} and ended_at is null
  `);

  const pending = (await tx.execute(sql`
    select id from tier2.form_assignment
    where patient_id = ${input.patientId}
      and practice_id = ${input.practiceId}
      and status in ('pending', 'in_progress')
      ${input.appointmentId ? sql`and appointment_ref = ${input.appointmentId}` : sql``}
    order by assigned_at
  `)) as unknown as { id: string }[];
  if (pending.length === 0) return null;

  const expiresAt = new Date(Date.now() + DEFAULT_SESSION_MINUTES * 60_000);
  const rows = (await tx.execute(sql`
    insert into tier2.kiosk_session
      (device_ref, practice_id, patient_id, appointment_ref, opened_by,
       access_key_ref, expires_at, assignments)
    values (${input.deviceId}, ${input.practiceId}, ${input.patientId},
            ${input.appointmentId}, ${input.openedBy}::uuid,
            ${input.accessKeyRef}::uuid,
            ${expiresAt.toISOString()}::timestamptz,
            ${sql.raw(`ARRAY[${pending.map((p) => `'${p.id}'::uuid`).join(",")}]`)})
    returning id, expires_at
  `)) as unknown as { id: string; expires_at: string | Date }[];

  return {
    sessionId: rows[0].id,
    patientId: input.patientId,
    expiresAt: new Date(rows[0].expires_at).toISOString(),
    assignmentIds: pending.map((p) => p.id),
  };
}

/**
 * The tablet scanned a key (plan Pas 6): the QR in the patient's e-mail, or
 * the 10-minute one the front desk showed. The same session as a hand-over,
 * with the same allow-list rules; it names the key instead of a hand-over
 * (0102), and the staff member who showed a screen key when there is one.
 *
 * ⚠️ The caller has already checked that the key belongs to THIS tablet's
 * practice and spent a screen key; this only writes the session.
 */
export async function openSessionFromKey(input: {
  deviceId: string;
  practiceId: string;
  patientId: string;
  appointmentId: string | null;
  openedBy: string | null;
  accessKeyRef: string;
}): Promise<{ ok: true; session: KioskSessionView } | { ok: false; error: KioskFailure }> {
  if (!(await deviceIsActiveIn(input.deviceId, input.practiceId))) {
    return fail("GONE", "Dispozitivul nu există în acest cabinet.");
  }
  const session = await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "kiosk_session.write",
      resourceTable: "tier2.kiosk_session",
      patientId: input.patientId,
    },
    (tx) => insertSession(tx, input),
  );
  if (!session) return fail("VALIDATION", "Pacientul nu are formulare de completat.");
  return { ok: true, session };
}

async function deviceIsActiveIn(deviceId: string, practiceId: string): Promise<boolean> {
  const [device] = await db1
    .select({ id: kioskDevice.id })
    .from(kioskDevice)
    .where(
      and(
        eq(kioskDevice.id, deviceId),
        eq(kioskDevice.practiceId, practiceId),
        eq(kioskDevice.active, true),
      ),
    )
    .limit(1);
  return Boolean(device);
}

export type LiveSession = KioskSessionView & {
  locked: boolean;
  /** A minor's session: the child's first name (#40); null for an adult. */
  forChild: string | null;
  /** What the Aparținător ticks before signing a consent (#46); null for the patient. */
  guardianDeclaration: string | null;
};

/** Whose session it is (#40, #46), read with the session row, not on every poll. */
function whoFills(row: {
  first_name: string | null;
  full_name: string | null;
  date_of_birth: string | null;
  legal_guardian: { name: string | null; relation: string | null } | null;
}): { forChild: string | null; guardianDeclaration: string | null } {
  if (row.full_name === null) return { forChild: null, guardianDeclaration: null };
  const patient = {
    firstName: row.first_name,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    guardian: row.legal_guardian,
  };
  return {
    forChild: messageSubject(patient)?.child ?? null,
    guardianDeclaration: guardianDeclaration(consentSignerFor(patient)),
  };
}

/**
 * The device's current session, if it is genuinely live.
 *
 * ⚠️ Liveness is RE-DERIVED here, never trusted from `ended_at` alone. An
 * expired session that no sweeper has closed yet must already be dead to
 * every reader — otherwise the hard timeout is only as reliable as the cron.
 */
export async function liveSessionForDevice(
  deviceId: string,
  practiceId: string,
): Promise<LiveSession | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "kiosk_session.read", resourceTable: "tier2.kiosk_session" },
    async (tx) =>
      (await tx.execute(sql`
        select s.id, s.patient_id, s.expires_at, s.assignments, s.last_activity_at,
               p.first_name, p.full_name, p.date_of_birth::text as date_of_birth, p.legal_guardian
        from tier2.kiosk_session s
        left join tier2.patients p on p.id = s.patient_id
        where s.device_ref = ${deviceId}
          and s.ended_at is null
          and s.expires_at > now()
        limit 1
      `)) as unknown as {
        id: string;
        patient_id: string;
        expires_at: string | Date;
        assignments: string[];
        last_activity_at: string | Date;
        first_name: string | null;
        full_name: string | null;
        date_of_birth: string | null;
        legal_guardian: { name: string | null; relation: string | null } | null;
      }[],
  );
  const row = rows?.[0];
  if (!row) return null;

  // §6.5 step 3: "auto-lock on inactivity". Locked ≠ ended — the patient
  // re-identifies and continues, rather than losing what they have typed.
  const idleMs = Date.now() - new Date(row.last_activity_at).getTime();
  return {
    sessionId: row.id,
    patientId: row.patient_id,
    expiresAt: new Date(row.expires_at).toISOString(),
    assignmentIds: row.assignments,
    locked: idleMs > INACTIVITY_LOCK_MINUTES * 60_000,
    // Read with the session, not on every poll (#40): whose session it is
    // cannot change while it lasts.
    ...whoFills(row),
  };
}

/**
 * The assignments this session may show (§6.5 step 2).
 *
 * ⚠️ INTERSECTS with the session's stored allow-list. It never asks "what does
 * this patient owe" — that query would widen mid-session, putting a form on a
 * tablet the staff member never handed over.
 */
export async function assignmentsForSession(
  practiceId: string,
  sessionId: string,
): Promise<
  {
    id: string;
    formTemplateRef: string;
    version: number;
    isConsent: boolean;
    patientId: string;
  }[]
> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "form_assignment.read", resourceTable: "tier2.form_assignment" },
    async (tx) =>
      (await tx.execute(sql`
        select a.id, a.form_template_ref, a.form_template_version, a.is_consent,
               a.patient_id
        from tier2.kiosk_session s
        join tier2.form_assignment a on a.id = any(s.assignments)
        where s.id = ${sessionId}
          and s.ended_at is null
          and s.expires_at > now()
          and a.status in ('pending', 'in_progress')
        order by a.assigned_at
      `)) as unknown as {
        id: string;
        form_template_ref: string;
        form_template_version: number;
        is_consent: boolean;
        patient_id: string;
      }[],
  );
  return (rows ?? []).map((r) => ({
    id: r.id,
    formTemplateRef: r.form_template_ref,
    version: r.form_template_version,
    isConsent: r.is_consent,
    patientId: r.patient_id,
  }));
}

/** Refresh the inactivity clock. Does not extend the HARD timeout. */
export async function touchSession(
  practiceId: string,
  sessionId: string,
): Promise<void> {
  await runWithAuditedSystemContext(
    practiceId,
    { action: "kiosk_session.write", resourceTable: "tier2.kiosk_session" },
    (tx) =>
      tx.execute(sql`
        update tier2.kiosk_session set last_activity_at = now()
        where id = ${sessionId} and ended_at is null
      `),
  );
}

export async function completeAssignment(
  practiceId: string,
  input: {
    sessionId: string;
    assignmentId: string;
    completedBy: "patient" | "guardian" | "staff";
    /** The answers. Absent only for the legacy status-only path. */
    values?: unknown;
    /** The Aparținător ticked the declaration (#46): required on a minor's consent. */
    guardianDeclared?: boolean;
  },
): Promise<{ ok: true } | { ok: false; error: KioskFailure }> {
  const allowed = await assignmentsForSession(practiceId, input.sessionId);
  const target = allowed.find((a) => a.id === input.assignmentId);
  // Not in the session's allow-list, or the session is no longer live.
  if (!target) {
    return fail("EXPIRED", "Sesiunea s-a încheiat sau formularul nu face parte din ea.");
  }

  // 🔴 BEFORE the write, not after: a consent tapped by staff is not a consent.
  //
  // ponytail: `completedBy` is SELF-ASSERTED by the tablet — the device cookie
  // proves which practice, never which pair of hands. It records a claim,
  // auditable against the session's opened_by, and the 0071 CHECK is the
  // backstop. A real attestation would need per-person kiosk sign-in.
  if (target.isConsent && input.completedBy === "staff") {
    return fail(
      "FORBIDDEN",
      "Consimțământul se semnează personal de pacient. Dacă pacientul nu poate, " +
        "consimțământul se ia pe hârtie și se atașează la dosar.",
    );
  }

  // Who signs (#46), from the record: a minor's Aparținător signs a consent
  // only after the declaration. An unreadable record refuses a CONSENT (a
  // legal record is never attributed by guess) and lets anything else
  // through as the patient's.
  let signer: ConsentSigner;
  try {
    signer = await readConsentSigner(practiceId, target.patientId);
  } catch (err) {
    console.error("[kiosk] reading who signs failed:", err instanceof Error ? err.message : err);
    if (target.isConsent) return fail("UNAVAILABLE", "Nu am putut înregistra acum. Reîncercați peste câteva momente.");
    signer = { signedBy: "patient" };
  }
  if (target.isConsent && signer.signedBy === "guardian" && !input.guardianDeclared) {
    return fail("VALIDATION", "Bifați declarația de aparținător ca să semnați consimțământul.");
  }

  // The ANSWERS, through the same tail the link and the legacy intake use, so
  // a form filled on the tablet reaches the cumulative record and the red-flag
  // escalation exactly like one filled at home. Before this, the kiosk stored
  // no answers at all — it only flipped a status.
  const resolved = await loadAssignment(practiceId, input.assignmentId, target.patientId);
  if (!resolved) return fail("GONE", "Formularul nu mai poate fi completat.");

  if (input.values !== undefined) {
    const persisted = await persistAssignmentAnswers(practiceId, {
      assignment: resolved,
      values: input.values,
      context: "kiosk",
    });
    if (!persisted.ok) {
      return persisted.reason === "duplicate"
        ? fail("GONE", "Formularul a fost deja completat.")
        : fail("VALIDATION", "Vă rugăm să verificați câmpurile marcate.");
    }
  }

  // A minor's forms are filled by the Aparținător (#40). The tablet only
  // ever says "patient"; the server knows whose session it is.
  const completedBy = input.completedBy === "patient" ? signer.signedBy : input.completedBy;

  const rows = await runWithAuditedSystemContext(
    practiceId,
    {
      action: "form_assignment.write",
      resourceTable: "tier2.form_assignment",
      resourceId: input.assignmentId,
    },
    async (tx) => {
      const updated = (await tx.execute(sql`
        update tier2.form_assignment
        set status = 'completed',
            completed_at = now(),
            completed_by = ${completedBy},
            -- §6.5 step 5: assisted completion "must be recorded, not hidden".
            -- The channel distinguishes the two cases permanently.
            channel = ${input.completedBy === "staff" ? "staff_assisted" : "kiosk"}
        where id = ${input.assignmentId} and status <> 'completed'
        returning id
      `)) as unknown as { id: string }[];

      // The consent RECORD, in the same transaction as the completion — the
      // two must not be separable. method 'in_office': the patient signed on a
      // cabinet device, at the desk.
      if (updated.length > 0 && target.isConsent) {
        const kind = await consentKindForTemplate(resolved.formTemplateRef);
        if (kind) {
          await recordConsent(tx, {
            patientId: resolved.patientId,
            practiceId,
            kind,
            formTemplateVersionId: resolved.versionId,
            documentVersion: String(resolved.version),
            method: "in_office",
            signer,
          });
        }
      }
      return updated;
    },
  );
  return (rows?.length ?? 0) > 0
    ? { ok: true }
    : fail("GONE", "Formularul nu mai poate fi completat.");
}

/**
 * End the session (§6.5 step 4).
 *
 * After this the device has nothing to show: liveSessionForDevice returns
 * null, so the client renders the neutral screen. No patient data is held on
 * the device in the first place — every read goes through the session.
 */
export async function endSession(
  practiceId: string,
  input: { sessionId: string; reason: "completed" | "timeout" | "staff_closed" },
): Promise<void> {
  await runWithAuditedSystemContext(
    practiceId,
    {
      action: "kiosk_session.write",
      resourceTable: "tier2.kiosk_session",
      resourceId: input.sessionId,
    },
    (tx) =>
      tx.execute(sql`
        update tier2.kiosk_session
        set ended_at = now(), end_reason = ${input.reason}
        where id = ${input.sessionId} and ended_at is null
      `),
  );
}

/**
 * Sweep sessions past their hard timeout.
 *
 * A convenience for tidy data, NOT the enforcement — every reader already
 * re-derives liveness from expires_at, so a sweeper that never ran would
 * change nothing about what a device can see.
 */
export async function expireStaleSessions(practiceId: string): Promise<number> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "kiosk_session.write", resourceTable: "tier2.kiosk_session" },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.kiosk_session
        set ended_at = now(), end_reason = 'timeout'
        where practice_id = ${practiceId}
          and ended_at is null
          and expires_at <= now()
        returning id
      `)) as unknown as { id: string }[],
  );
  return rows?.length ?? 0;
}
