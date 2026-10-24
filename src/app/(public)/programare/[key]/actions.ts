"use server";

import {
  cancelAppointmentByKey,
  confirmAppointmentByKey,
  type KeyActionResult,
  moveAppointmentByKey,
} from "@/features/schedule/server/action-link";

// The buttons of /programare/<key> and of its «Mut» page. The key is the credential: it names
// one Programare, and action-link.ts re-derives from it what may be done now.

export async function confirmFromLink(key: string): Promise<KeyActionResult> {
  return confirmAppointmentByKey(key);
}

export async function cancelFromLink(key: string): Promise<KeyActionResult> {
  return cancelAppointmentByKey(key);
}

export async function moveFromLink(key: string, startsAt: string): Promise<KeyActionResult> {
  return moveAppointmentByKey(key, startsAt);
}
