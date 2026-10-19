// Parafă normalisation for the profile form.
//
// The CNAS XSD (physicianStencilNo, CommonReportingTypesPE.xsd) expects 5–6
// uppercase letters or digits. Here we only WARN when a code doesn't match:
// the College of Physicians sets the format, and refusing a valid code over a
// guessed rule would block a doctor from issuing anything. The strict check
// runs where it matters, when CNAS XML is built.

const MAX_LENGTH = 32; // tier1.members.parafa VARCHAR(32), 0072
const CNAS_SHAPE = /^[A-Z0-9]{5,6}$/;

export function normaliseParafa(input: string): { value: string | null; warning: string | null } {
  const value = input.replace(/\s+/g, "").toUpperCase();
  if (value.length > MAX_LENGTH) {
    throw new Error(`Codul de parafă poate avea cel mult ${MAX_LENGTH} caractere.`);
  }
  if (!value) return { value: null, warning: null };
  return {
    value,
    warning: CNAS_SHAPE.test(value)
      ? null
      : "Codul nu are forma folosită de CNAS (5–6 litere mari sau cifre). Verificați-l pe parafă.",
  };
}
