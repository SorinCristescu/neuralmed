import { randomBytes, randomInt } from "node:crypto";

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

/** Only lab-shaped calls are accepted back from the browser. */
export function isLabCall(call: { callSid?: unknown; phone?: unknown }): call is LabCall {
  return (
    typeof call.callSid === "string" &&
    CALL_SID.test(call.callSid) &&
    typeof call.phone === "string" &&
    LAB_PHONE.test(call.phone)
  );
}
