"use server";

import { z } from "zod";

import {
  listDevices,
  openSession,
  registerDevice,
  revokeDevice,
  type KioskDeviceRow,
} from "@/features/kiosk/server/session";
import { canManage, canSchedule } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";

// Staff-side kiosk actions (W11 UI, plan phase E).
//
// ⚠️ THE TABLET NEVER CALLS ANY OF THESE. openSession requires `opened_by` —
// a named staff member accountable for having identified the person now
// holding the device — so it can only run under a Clerk practice session. The
// tablet's entire privilege is "show the forms of whatever session names me".
//
// Registration and revocation are ADMIN work; opening a session is front-desk
// work. Two different capabilities, because handing a tablet to a patient
// happens fifty times a day and enrolling one happens twice a year.

type ErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE";
export type KioskStaffResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: { code: ErrorCode; message: string } };

const fail = (code: ErrorCode, message: string) =>
  ({ ok: false as const, error: { code, message } });

async function requireSchedule(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return canSchedule(ctx) ? ctx : null;
}

async function requireAdmin(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return canManage(ctx) ? ctx : null;
}

/** The practice's tablets, with last-seen and in-use state. */
export async function getDevices(): Promise<
  { ok: true; devices: KioskDeviceRow[] } | ReturnType<typeof fail>
> {
  const ctx = await requireSchedule();
  if (!ctx) return fail("FORBIDDEN", "Acces restricționat.");
  return { ok: true as const, devices: await listDevices(ctx) };
}

/**
 * Enrol a tablet. Returns the token ONCE — it is never readable again.
 *
 * The token is also rotated the moment the tablet uses it (device.ts), so a
 * code left on a sticky note cannot enrol a second device later.
 */
export async function createDevice(input: { label: string }) {
  const parsed = z
    .object({ label: z.string().trim().min(2).max(80) })
    .safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Numele dispozitivului este obligatoriu.");

  const ctx = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorii înregistrează dispozitive.");

  const result = await registerDevice(ctx, parsed.data);
  if (!result.ok) return fail("VALIDATION", result.error.message);
  return { ok: true as const, data: { token: result.token, deviceId: result.deviceId } };
}

/** 🔴 The answer to "the tablet is gone" — deactivates AND closes its session. */
export async function revoke(input: { deviceId: string }) {
  const parsed = z.object({ deviceId: z.uuid() }).safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dispozitiv invalid.");

  const ctx = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorii revocă dispozitive.");

  const result = await revokeDevice(ctx, parsed.data.deviceId);
  return result.ok ? { ok: true as const } : fail("GONE", "Dispozitivul nu există.");
}

const handoverSchema = z.object({
  deviceId: z.uuid(),
  patientId: z.uuid(),
  appointmentId: z.uuid().optional(),
});

/**
 * Hand the device to a patient (§6.5 step 1).
 *
 * ⚠️ Front-desk capability, not admin: this is the fifty-times-a-day action.
 * `opened_by` is the caller, which is what makes the session attributable —
 * and what makes the tablet's later "staff completed this" claim checkable
 * against a real person.
 */
export async function handOverDevice(input: z.infer<typeof handoverSchema>) {
  const parsed = handoverSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");

  const ctx = await requireSchedule();
  if (!ctx) return fail("FORBIDDEN", "Acces restricționat.");

  const result = await openSession(ctx, {
    deviceId: parsed.data.deviceId,
    patientId: parsed.data.patientId,
    appointmentId: parsed.data.appointmentId ?? null,
  });
  if (!result.ok) {
    return fail(
      result.error.code === "VALIDATION" ? "VALIDATION" : "GONE",
      result.error.message,
    );
  }
  return { ok: true as const };
}
