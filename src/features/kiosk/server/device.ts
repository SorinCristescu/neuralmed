import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";

import { deviceForToken } from "@/features/kiosk/server/session";
import { db1 } from "@/lib/db/tier1/client";
import { kioskDevice } from "@/lib/db/tier1/schema";

// Kiosk device identity (W11 UI, plan phase E).
//
// ── THE FOURTH AUTH MODE ───────────────────────────────────────────────────
// The three existing modes all rest on a Clerk session: practice (session +
// org), platform (session), portal (session, no org). A waiting-room tablet is
// signed in as NOBODY. Its credential is a long-lived device token, and the
// entire question of this module is where that token lives.
//
// 🔴 httpOnly COOKIE. NOT A URL TOKEN, NOT localStorage.
//
//   URL — the shape /intake/[token] uses. That token gets away with it because
//     it is single-use, expiry-bounded and worthless once submitted. A DEVICE
//     token is long-lived: in the address bar it lands in history, in the
//     Referer header and in every access log, and a patient who glances at the
//     tablet owns it permanently.
//   localStorage — must be JS-readable to be sent, so it is XSS-exfiltratable
//     and readable by anyone who opens devtools on a device sitting in a
//     public room.
//   Cookie — httpOnly defeats both. `path: "/kiosk"` means an XSS anywhere
//     else in the app cannot even cause a request that carries it, and
//     SameSite=Strict plus Next's server-action origin check covers CSRF.
//
// The sliding expiry is deliberate: a tablet stolen and left in a drawer stops
// working on its own.

const COOKIE = "nm_kiosk";
const MAX_AGE_DAYS = 90;

export type EnrolledDevice = { deviceId: string; practiceId: string };

/**
 * Enrol this browser as a registered device.
 *
 * ⚠️ ROTATES THE TOKEN. The one staff typed in is dead the moment the tablet
 * holds its replacement, which kills the sticky-note leak class outright: a
 * token written on paper, pasted into a chat, or left in a setup email cannot
 * enrol a second device later.
 */
export async function enrolDevice(
  presentedToken: string,
): Promise<EnrolledDevice | null> {
  const device = await deviceForToken(presentedToken.trim());
  if (!device) return null;

  const rotated = randomBytes(32).toString("base64url");
  await db1
    .update(kioskDevice)
    .set({
      deviceTokenHash: createHash("sha256").update(rotated).digest("hex"),
      lastSeenAt: new Date(),
    })
    .where(eq(kioskDevice.id, device.id));

  const jar = await cookies();
  jar.set(COOKIE, rotated, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    // Scoped so no other part of the app can ever transmit it.
    path: "/kiosk",
    maxAge: MAX_AGE_DAYS * 24 * 60 * 60,
  });
  return { deviceId: device.id, practiceId: device.practiceId };
}

/**
 * The device this request is coming from, or null.
 *
 * ⚠️ THE ONLY WAY A KIOSK REQUEST LEARNS ITS OWN IDENTITY. Every kiosk action
 * calls this and derives practiceId from it — none of them accepts a
 * practiceId or a sessionId from the client. Passing a client-supplied
 * sessionId through would let one tablet complete another practice's
 * assignment.
 *
 * A revoked device returns null, indistinguishable from an unenrolled one.
 * That is correct: the tablet should show the enrolment screen either way, and
 * a thief learns nothing from the difference.
 */
export async function currentDevice(): Promise<EnrolledDevice | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;

  const device = await deviceForToken(token);
  if (!device) return null;

  // Slide the expiry on every successful resolve, so a tablet in daily use
  // never expires and one that stops being used eventually does.
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/kiosk",
    maxAge: MAX_AGE_DAYS * 24 * 60 * 60,
  });
  return { deviceId: device.id, practiceId: device.practiceId };
}

/** Forget this device on this tablet — the staff "unpair" action. */
export async function forgetDevice(): Promise<void> {
  const jar = await cookies();
  jar.delete({ name: COOKIE, path: "/kiosk" });
}

/** Is this device still registered and active? Used by the unpair guard. */
export async function deviceIsActive(deviceId: string): Promise<boolean> {
  const [row] = await db1
    .select({ id: kioskDevice.id })
    .from(kioskDevice)
    .where(and(eq(kioskDevice.id, deviceId), eq(kioskDevice.active, true)))
    .limit(1);
  return Boolean(row);
}
