// The one phone format (spec #1, D3). Every number NeuralMed stores, looks
// up, hashes or sends to is E.164: "+40722123456". Romanian numbers are
// accepted in any spelling a person types or a provider sends (07…, +407…,
// +40 (0)7…, 00407…, 407…, 722…, landlines 02…/03…, with spaces, dashes,
// dots or brackets). A foreign number must carry its country prefix (+ or
// 00): a bare foreign-looking number is refused rather than guessed.

const ALLOWED = /^[\d\s()+.\-/]+$/;

type Typed = {
  digits: string;
  /** Digits after the international prefix (+ or 00), or null without one. */
  international: string | null;
};

function read(input: string | null | undefined): Typed | null {
  const typed = (input ?? "").trim();
  if (!typed || !ALLOWED.test(typed)) return null;
  const digits = typed.replace(/\D/g, "");
  const international = typed.startsWith("+")
    ? digits
    : digits.startsWith("00")
      ? digits.slice(2)
      : null;
  return { digits, international };
}

// A Romanian national significant number: 9 digits, mobile (7…) or
// landline (2…/3…). "+40 (0)722…" keeps the national 0 after the prefix.
function romanian(nsn: string): string | null {
  const n = nsn.length === 10 && nsn.startsWith("0") ? nsn.slice(1) : nsn;
  return /^[237]\d{8}$/.test(n) ? `+40${n}` : null;
}

/** Any spelling of a phone number → E.164, or null when it is not one. */
export function toE164(input: string | null | undefined): string | null {
  const t = read(input);
  if (!t) return null;
  const { digits, international } = t;
  if (international !== null) {
    if (international.startsWith("40")) return romanian(international.slice(2));
    return /^[1-9]\d{7,14}$/.test(international) ? `+${international}` : null;
  }
  if (digits.length === 11 && digits.startsWith("40")) return romanian(digits.slice(2));
  if (digits.startsWith("0")) return romanian(digits.slice(1));
  if (digits.length === 9) return romanian(digits);
  return null;
}

/** A Romanian number (mobile or landline), in any spelling. */
export function isRomanianPhone(input: string | null | undefined): boolean {
  return toE164(input)?.startsWith("+40") ?? false;
}

/**
 * For numbers a provider hands us (Twilio `From` / `To`) or a record holds:
 * the E.164 form, or — for something that is not a dialable number, such as a
 * withheld caller ID — the value stripped to digits and +, so it still
 * compares to itself.
 */
export function canonicalPhone(input: string): string {
  return toE164(input) ?? input.replace(/[^\d+]/g, "");
}

/**
 * The spellings a stored record may hold for this number: its E.164 form
 * and the forms older records were saved in (national "07…", "0040…",
 * "0049…"). Lookups (by value or by hash) try all of them until the launch
 * cleanup (#16) rewrites the old rows.
 */
export function phoneVariants(input: string): string[] {
  const e164 = toE164(input);
  if (!e164) return [input.replace(/[^\d+]/g, "")];
  const variants = [e164, `00${e164.slice(1)}`];
  if (e164.startsWith("+40")) variants.push(`0${e164.slice(3)}`);
  return variants;
}

/**
 * Prefixes to search a phone column with for what someone typed in a search
 * box: "0722" finds "+40722…" (and an older "0722…"), "+40 722" and "722"
 * too. Null when the text is not the start of a phone number.
 */
export function phoneSearchPrefixes(query: string): string[] | null {
  const t = read(query);
  if (!t || t.digits.length < 3) return null;
  const { digits, international } = t;
  const romanianNsn = (nsn: string) => [`+40${nsn}`, `0${nsn}`];
  if (international !== null) {
    if (!international.startsWith("40")) return [`+${international}`];
    const nsn = international.slice(2).replace(/^0/, "");
    return nsn ? romanianNsn(nsn) : null;
  }
  if (digits.startsWith("0")) return romanianNsn(digits.slice(1));
  if (/^[237]/.test(digits)) return [...romanianNsn(digits), digits];
  return [digits];
}
