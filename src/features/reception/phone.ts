import { isValidRoPhone, roDigits } from "@/features/platform/demoSchema";

// The reception number is matched against Twilio's `To` field on every
// inbound call and message, and Twilio always sends E.164. A number stored
// in national form ("0311234567") would therefore never match "+40311234567"
// and reception would silently receive nothing — so normalise on the way in,
// not at lookup time.
//
// Deliberately NOT toRoE164() from the schedule feature: that one only
// accepts mobiles (07…), and reception numbers are frequently Bucharest
// landlines (021/031). roDigits already tolerates +40 / 0040 / dropped-zero
// spellings for mobiles AND landlines.

/** RO phone in any accepted spelling → E.164, or null when invalid. */
export function receptionPhoneE164(input: string): string | null {
  if (!isValidRoPhone(input)) return null;
  return `+40${roDigits(input).slice(1)}`;
}

/** E.164 (or anything) → the national spelling a Romanian reads back. */
export function receptionPhoneDisplay(stored: string | null): string {
  if (!stored) return "";
  const d = roDigits(stored);
  if (!/^0[237]\d{8}$/.test(d)) return stored; // non-RO — show as stored
  return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 10)].filter(Boolean).join(" ");
}
