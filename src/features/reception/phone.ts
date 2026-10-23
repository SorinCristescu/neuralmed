import { roDigits } from "@/features/platform/demoSchema";
import { toE164 } from "@/lib/phone";

// The reception number is matched against Twilio's `To` field on every
// inbound call and message, and Twilio always sends E.164 — so it is stored
// in that form (lib/phone, the one normalizer). A practice's reception line
// is Romanian: a foreign number is refused here.

/** RO phone in any accepted spelling → E.164, or null when invalid or foreign. */
export function receptionPhoneE164(input: string): string | null {
  const e164 = toE164(input);
  return e164?.startsWith("+40") ? e164 : null;
}

/** E.164 (or anything) → the national spelling a Romanian reads back. */
export function receptionPhoneDisplay(stored: string | null): string {
  if (!stored) return "";
  const d = roDigits(stored);
  if (!/^0[237]\d{8}$/.test(d)) return stored; // non-RO — show as stored
  return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 10)].filter(Boolean).join(" ");
}
