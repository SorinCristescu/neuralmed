// The one phone format (spec #1, D3). Every number NeuralMed stores, looks
// up, hashes or sends to is E.164: "+40722123456". Romanian numbers are
// accepted in any spelling a person types or a provider sends (07…, +407…,
// 00407…, 407…, 722…, landlines 02…/03…, with spaces, dashes, dots or
// brackets). A foreign number must carry its country prefix (+ or 00): a bare
// foreign-looking number is refused rather than guessed.

const ALLOWED = /^[\d\s()+.\-/]+$/;

// A Romanian national significant number: 9 digits, mobile (7…) or
// landline (2…/3…).
function romanian(nsn: string): string | null {
  return /^[237]\d{8}$/.test(nsn) ? `+40${nsn}` : null;
}

/** Any spelling of a phone number → E.164, or null when it is not one. */
export function toE164(input: string | null | undefined): string | null {
  const typed = (input ?? "").trim();
  if (!typed || !ALLOWED.test(typed)) return null;
  const digits = typed.replace(/\D/g, "");

  const international = typed.startsWith("+")
    ? digits
    : digits.startsWith("00")
      ? digits.slice(2)
      : null;
  if (international !== null) {
    if (international.startsWith("40")) return romanian(international.slice(2));
    return /^[1-9]\d{7,14}$/.test(international) ? `+${international}` : null;
  }

  if (digits.length === 11 && digits.startsWith("40")) return romanian(digits.slice(2));
  if (digits.startsWith("0")) return romanian(digits.slice(1));
  if (digits.length === 9) return romanian(digits);
  return null;
}

/**
 * The spellings a stored record may hold for this number: its E.164 form
 * and, for a Romanian number, the national form older records were saved
 * in. Lookups (by value or by hash) try all of them. An invalid number falls
 * back to what was typed, stripped to digits and +.
 */
export function phoneVariants(input: string): string[] {
  const e164 = toE164(input);
  if (!e164) return [input.replace(/[^\d+]/g, "")];
  return e164.startsWith("+40") ? [e164, `0${e164.slice(3)}`] : [e164];
}

/**
 * Prefixes to search a phone column with for what someone typed in a search
 * box: "0722" finds "+40722…" (and an older "0722…"), "+40 722" finds both
 * too. Null when the text is not the start of a phone number.
 */
export function phoneSearchPrefixes(query: string): string[] | null {
  const typed = query.trim();
  if (!typed || !ALLOWED.test(typed)) return null;
  const digits = typed.replace(/\D/g, "");
  if (digits.length < 3) return null;

  const international = typed.startsWith("+")
    ? digits
    : digits.startsWith("00")
      ? digits.slice(2)
      : null;
  if (international !== null) {
    if (!international.startsWith("40")) return [`+${international}`];
    const nsn = international.slice(2);
    return nsn ? [`+40${nsn}`, `0${nsn}`] : null;
  }
  if (digits.startsWith("0")) {
    const nsn = digits.slice(1);
    return [`+40${nsn}`, `0${nsn}`];
  }
  return [digits];
}

/**
 * For numbers a provider hands us (Twilio `From` / `To`): the E.164 form, or
 * — for something that is not a dialable number, such as a withheld caller
 * ID — the value stripped to digits and +, so it still compares to itself.
 */
export function canonicalPhone(input: string): string {
  return toE164(input) ?? input.replace(/[^\d+]/g, "");
}
