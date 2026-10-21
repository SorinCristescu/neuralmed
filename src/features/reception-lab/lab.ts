import { randomBytes, randomInt } from "node:crypto";

import { fromAppTime, toAppTime } from "@/lib/datetime";

// Pure helpers for the Platform reception lab (Configurare recepție).
//
// Every lab session is a fresh fake call: a new Twilio-shaped CallSid and a
// new caller phone from the unallocated +40 700 range. The voice thread is
// keyed on (practice, phone, channel), so reusing a phone would carry the
// previous session's history, pending action and freeze into the next one.

const LAB_PHONE = /^\+40700\d{6}$/;
const CALL_SID = /^CA[0-9a-f]{32}$/;

export type LabCall = { callSid: string; phone: string };

export function newLabCall(): LabCall {
  return {
    callSid: `CA${randomBytes(16).toString("hex")}`,
    phone: `+40700${String(randomInt(0, 1_000_000)).padStart(6, "0")}`,
  };
}

/** A phone from the lab's own range (never a real number). */
export function isLabPhone(phone: unknown): phone is string {
  return typeof phone === "string" && LAB_PHONE.test(phone);
}

/** Only lab-shaped calls are accepted back from the browser. */
export function isLabCall(call: { callSid?: unknown; phone?: unknown }): call is LabCall {
  return (
    typeof call.callSid === "string" &&
    CALL_SID.test(call.callSid) &&
    typeof call.phone === "string" &&
    LAB_PHONE.test(call.phone)
  );
}

// "Pacient cunoscut": one fixed test patient whose phone the lab reuses, so
// the receptionist recognises the number (identification, "când am
// programare?", cancel, reschedule). Their thread is reset at every new lab
// call so tests never inherit each other's history.
export const KNOWN_LAB_PHONE = "+40700000999";
export const KNOWN_LAB_NAME = "Ion Test";

/** Wall-clock candidates (Europe/Bucharest) for the known patient's upcoming
 *  appointment: 11:00, 12:00, 14:00 on the next weekdays, as UTC instants. */
export function knownPatientSlots(now: Date, days = 7): Date[] {
  const local = toAppTime(now);
  const out: Date[] = [];
  for (let d = 1; d <= days; d++) {
    const day = new Date(local.getFullYear(), local.getMonth(), local.getDate() + d);
    const weekday = day.getDay(); // 0 Sunday … 6 Saturday
    if (weekday === 0 || weekday === 6) continue;
    for (const hour of [11, 12, 14]) {
      const wall = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0);
      out.push(fromAppTime(wall));
    }
  }
  return out;
}
