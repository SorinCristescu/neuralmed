// Romanian CNP (cod numeric personal) checksum validation (TASK-032; the
// PRD stores cnp "validated via checksum"). Format: S AA LL ZZ JJ NNN C —
// 13 digits; the control digit C is the weighted sum of the first 12
// against 2-7-9-1-4-6-3-5-8-2-7-9, mod 11, where 10 maps to 1.

const WEIGHTS = [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9];

export function isValidCnp(cnp: string): boolean {
  if (!/^\d{13}$/.test(cnp)) return false;

  const digits = [...cnp].map(Number);
  if (digits[0] === 0) return false; // S ∈ 1..9

  const month = digits[3] * 10 + digits[4];
  const day = digits[5] * 10 + digits[6];
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * digits[i], 0);
  const control = sum % 11 === 10 ? 1 : sum % 11;
  return control === digits[12];
}

/**
 * What a valid CNP says about its holder (spec #1, D5): the birth date and
 * the sex. S is the sex (odd = M, even = F) and the century: 1/2 → 1900s,
 * 3/4 → 1800s, 5/6 → 2000s; 7/8 (foreign residents) take the century that
 * keeps the date in the past. 9 (foreigners) gives no sex. Null for an
 * invalid CNP or an impossible date.
 */
export function cnpFacts(
  cnp: string,
  today: Date = new Date(),
): { dateOfBirth: string; sex: "M" | "F" | null } | null {
  if (!isValidCnp(cnp)) return null;
  const s = Number(cnp[0]);
  const yy = Number(cnp.slice(1, 3));
  const mm = cnp.slice(3, 5);
  const dd = cnp.slice(5, 7);
  const real = (century: number) => {
    const iso = `${century + yy}-${mm}-${dd}`;
    const date = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : { iso, date };
  };
  const fixed = s === 1 || s === 2 ? 1900 : s === 3 || s === 4 ? 1800 : s === 5 || s === 6 ? 2000 : null;
  // 7/8/9: the 2000s unless that date is still to come, then the 1900s.
  const born = fixed !== null ? real(fixed) : (() => {
    const recent = real(2000);
    return recent && recent.date <= today ? recent : real(1900);
  })();
  if (!born) return null;
  const dateOfBirth = born.iso;
  return { dateOfBirth, sex: s === 9 ? null : s % 2 === 1 ? "M" : "F" };
}
