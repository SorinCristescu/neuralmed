"use server";

import {
  cancelAppointmentByKey,
  confirmAppointmentByKey,
  type KeyActionResult,
} from "@/features/schedule/server/action-link";

// The two buttons of /programare/<key>. The key is the credential: it names
// one Programare, and action-link.ts re-derives from it what may be done now.

export async function confirmFromLink(key: string): Promise<KeyActionResult> {
  return confirmAppointmentByKey(key);
}

export async function cancelFromLink(key: string): Promise<KeyActionResult> {
  return cancelAppointmentByKey(key);
}
