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
