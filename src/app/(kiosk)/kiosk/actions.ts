"use server";

import { z } from "zod";

import type { FormSchema } from "@/features/forms/schema";
import { currentDevice, enrolDevice, forgetDevice } from "@/features/kiosk/server/device";
import { openSessionByScan } from "@/features/kiosk/server/scan";
import { loadAssignment } from "@/features/onboarding/server/assignment-submit";
import {
  assignmentsForSession,
  completeAssignment,
  endSession,
  liveSessionForDevice,
  touchSession,
} from "@/features/kiosk/server/session";

// Kiosk device actions (W11 UI, plan phase E).
//
// 🔴 EVERY ACTION HERE TAKES AT MOST AN assignmentId. It NEVER takes a
// practiceId or a sessionId, even though the underlying functions do — those
// are re-derived from the httpOnly device cookie on every single call.
//
// The reason is that this is the one surface in the product with no human
// identity behind it. A tablet in a waiting room can be picked up by anyone,
// and its requests are shaped by whatever the page sends. If a client could
// name the session it was completing, one practice's tablet could complete
// another practice's assignment — the cookie is the only thing that may say
// who this device is.
//
// ⚠️ AND touchSession IS NOT EXPORTED AS A POLLING ACTION. See kioskPoll below.

type ErrorCode = "GONE" | "VALIDATION" | "EXPIRED" | "FORBIDDEN" | "UNAVAILABLE";
export type KioskActionResult =
  | { ok: true }
  | { ok: false; error: { code: ErrorCode; message: string } };

const fail = (code: ErrorCode, message: string): KioskActionResult => ({
  ok: false,
  error: { code, message },
});

const NO_DEVICE = fail(
  "FORBIDDEN",
  "Acest dispozitiv nu este înregistrat.",
);

/** Pair this tablet using a token issued by staff. */
export async function enrol(input: { token: string }): Promise<KioskActionResult> {
  const parsed = z
    .object({ token: z.string().trim().min(10).max(200) })
    .safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Cod invalid.");

  const device = await enrolDevice(parsed.data.token);
  // Same answer for a wrong code and a revoked device — a thief learns nothing
  // from the difference.
  return device ? { ok: true } : fail("FORBIDDEN", "Cod invalid sau expirat.");
}

export async function unpair(): Promise<KioskActionResult> {
  await forgetDevice();
  return { ok: true };
}

/**
 * «Scanează codul»: the tablet sends what its camera read, nothing else. The
 * practice is the device cookie's, as for every action here; scan.ts checks
 * the code belongs to it before anything opens.
 */
export async function scanCode(input: { text: string }): Promise<KioskActionResult> {
  const parsed = z.object({ text: z.string().max(500) }).safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Cod necunoscut.");
  const device = await currentDevice();
  if (!device) return NO_DEVICE;
  const result = await openSessionByScan(device, parsed.data.text);
  return result.ok ? { ok: true } : fail(result.error.code, result.error.message);
}

export type KioskState =
  | { state: "unenrolled" }
  | { state: "idle" }
  | { state: "locked" }
  | {
      state: "live";
      /** Display only — the server decides, always. */
      secondsLeft: number;
      /** A minor's session: the child's first name; the Aparținător fills the forms (#40). */
      forChild?: string | null;
      /** What the Aparținător ticks before signing a consent (#46). */
      guardianDeclaration?: string | null;
      forms: {
        id: string;
        isConsent: boolean;
        /** The PINNED schema — the tablet renders it, never fetches one. */
        schema: FormSchema;
        title: string;
      }[];
    };

/**
 * The tablet's whole world, computed server-side.
 *
 * ⚠️ THE CLIENT CLOCK IS NEVER TRUSTED. `secondsLeft` is for rendering a
 * countdown; every decision — expired, locked, may-complete — is re-derived
 * here from Postgres' `now()`. A tablet whose clock is wrong, or whose JS was
 * paused in a background tab, cannot talk itself into a live session.
 *
 * ⚠️ THIS DOES NOT TOUCH THE SESSION. Wiring the inactivity heartbeat to the
 * poll timer is the single easiest bug to ship here: it would keep an
 * abandoned tablet unlocked forever and silently delete the auto-lock. The
 * heartbeat is `keepAlive`, called on real input only.
 */
export async function kioskPoll(): Promise<KioskState> {
  const device = await currentDevice();
  if (!device) return { state: "unenrolled" };

  const session = await liveSessionForDevice(device.deviceId, device.practiceId);
  if (!session) return { state: "idle" };
  if (session.locked) return { state: "locked" };

  const allowed = await assignmentsForSession(device.practiceId, session.sessionId);
  // Resolve each assignment's pinned schema server-side. The tablet is given
  // exactly what it may render and nothing that would let it ask for more.
  const forms = [];
  for (const a of allowed) {
    const resolved = await loadAssignment(device.practiceId, a.id, a.patientId);
    if (!resolved) continue;
    forms.push({
      id: a.id,
      isConsent: a.isConsent,
      schema: resolved.schema,
      title: resolved.schema.title,
    });
  }
  // Every form done ⇒ nothing left to show. Reported as idle rather than an
  // empty live session, so the tablet returns to the neutral screen by itself.
  if (forms.length === 0) return { state: "idle" };

  return {
    state: "live",
    forChild: session.forChild,
    guardianDeclaration: session.guardianDeclaration,
    secondsLeft: Math.max(
      0,
      Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 1000),
    ),
    forms,
  };
}

/**
 * Inactivity heartbeat — called on REAL PATIENT INPUT ONLY.
 *
 * 🔴 Never call this from the poll timer. §6.5 step 3 requires auto-lock on
 * inactivity; a heartbeat on a timer means the tablet reports activity while
 * nobody is touching it, and the lock never fires.
 *
 * It refreshes the inactivity clock and NOT the hard timeout — a patient who
 * keeps typing still hits `expires_at` on schedule.
 */
export async function keepAlive(): Promise<KioskActionResult> {
  const device = await currentDevice();
  if (!device) return NO_DEVICE;

  const session = await liveSessionForDevice(device.deviceId, device.practiceId);
  if (!session) return fail("EXPIRED", "Sesiunea s-a încheiat.");

  await touchSession(device.practiceId, session.sessionId);
  return { ok: true };
}

const completeSchema = z.object({
  assignmentId: z.uuid(),
  // The answers. Validated server-side against the PINNED schema, in
  // forms/server/submit.ts — the shape is not known here.
  values: z.record(z.string(), z.unknown()),
  // 🔴 "staff" is ACCEPTED here and REFUSED for consents three layers down —
  // in completeAssignment, and again by the 0071 CHECK constraint. The
  // honest caveat: this flag is SELF-ASSERTED by the tablet. It records a
  // claim, auditable against the session's opened_by. It is not proof.
  completedBy: z.enum(["patient", "guardian", "staff"]),
  /** The Aparținător ticked the declaration (#46). */
  guardianDeclared: z.boolean().optional(),
});

/**
 * Mark one assigned form complete.
 *
 * The assignmentId is the ONLY thing the client names. practiceId and
 * sessionId come from the cookie, and completeAssignment then intersects the
 * id against the session's stored allow-list — so an id belonging to another
 * patient, another practice, or an assignment the staff member never handed
 * over is refused.
 */
export async function completeForm(
  input: z.infer<typeof completeSchema>,
): Promise<KioskActionResult> {
  const parsed = completeSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");

  const device = await currentDevice();
  if (!device) return NO_DEVICE;

  const session = await liveSessionForDevice(device.deviceId, device.practiceId);
  if (!session) return fail("EXPIRED", "Sesiunea s-a încheiat.");

  const result = await completeAssignment(device.practiceId, {
    sessionId: session.sessionId,
    assignmentId: parsed.data.assignmentId,
    completedBy: parsed.data.completedBy,
    values: parsed.data.values,
    guardianDeclared: parsed.data.guardianDeclared,
  });
  return result.ok ? { ok: true } : fail(result.error.code, result.error.message);
}

/** The patient (or staff) closes the session — §6.5 step 4. */
export async function finishSession(): Promise<KioskActionResult> {
  const device = await currentDevice();
  if (!device) return NO_DEVICE;

  const session = await liveSessionForDevice(device.deviceId, device.practiceId);
  if (!session) return { ok: true };

  await endSession(device.practiceId, {
    sessionId: session.sessionId,
    reason: "completed",
  });
  return { ok: true };
}
