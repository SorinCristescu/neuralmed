import "server-only";

import { accessKeyFromScan, practiceOfKey } from "@/features/onboarding/access-key-code";
import {
  consumeScreenKey,
  lookupAccessKey,
  mintAccessKey,
} from "@/features/onboarding/server/access-keys";
import { openSessionFromKey, type KioskFailure } from "@/features/kiosk/server/session";
import type { EnrolledDevice } from "@/features/kiosk/server/device";

// «Scanează codul» on the tablet (plan Pas 6). The tablet read a QR (the one
// in the patient's e-mail, or the 10-minute one the front desk shows) and
// sends what it read. The server decides everything:
//
//   1. it is one of our keys;
//   2. 🔴 the key's practice is THIS tablet's practice. Otherwise the answer
//      is the same «Cod necunoscut» as for garbage: another cabinet's tablet
//      learns nothing, not even that the code exists;
//   3. the key is live (a screen key is also spent here, atomically);
//   4. the patient has forms outstanding for that appointment.
//
// Then the SAME session a hand-over opens, with the same allow-list.

export const SCAN_MESSAGES = {
  unknown: "Cod necunoscut. Verificați că este codul primit de la acest cabinet.",
  used: "Codul a fost deja folosit. Cereți la recepție un cod nou.",
  expired: "Codul a expirat. Cereți la recepție un cod nou.",
  completed: "Formularele au fost deja completate. Vă mulțumim!",
  revoked: "Programarea a fost anulată. Vă rugăm să mergeți la recepție.",
} as const;

export async function openSessionByScan(
  device: EnrolledDevice,
  scanned: string,
): Promise<{ ok: true } | { ok: false; error: KioskFailure }> {
  const unknown = { ok: false as const, error: { code: "VALIDATION" as const, message: SCAN_MESSAGES.unknown } };

  const key = accessKeyFromScan(scanned);
  if (!key || practiceOfKey(key).toLowerCase() !== device.practiceId.toLowerCase()) return unknown;

  const found = await lookupAccessKey(key);
  if ("reason" in found) {
    if (found.reason === "invalid") return unknown;
    return { ok: false, error: { code: "EXPIRED", message: SCAN_MESSAGES[found.reason] } };
  }
  // Belt and braces: the lookup ran in the key's own practice context.
  if (found.practice_id !== device.practiceId || !found.patient_id) return unknown;

  let keyId = found.key.id;
  if (found.key.purpose === "screen") {
    if (!keyId || !(await consumeScreenKey(found.practice_id, keyId))) {
      return { ok: false, error: { code: "EXPIRED", message: SCAN_MESSAGES.used } };
    }
  }
  // A link sent before 0102 has no key row; the session must name one.
  if (!keyId) {
    const minted = await mintAccessKey({
      practiceId: found.practice_id,
      invitationId: found.id,
      purpose: "message",
    });
    if (!minted) return unknown;
    keyId = minted.id;
  }

  const opened = await openSessionFromKey({
    deviceId: device.deviceId,
    practiceId: device.practiceId,
    patientId: found.patient_id,
    appointmentId: found.appointment_ref,
    openedBy: found.key.purpose === "screen" ? found.key.createdBy : null,
    accessKeyRef: keyId,
  });
  if (!opened.ok) {
    return {
      ok: false,
      error:
        opened.error.code === "VALIDATION"
          ? { code: "VALIDATION", message: SCAN_MESSAGES.completed }
          : opened.error,
    };
  }
  return { ok: true };
}
