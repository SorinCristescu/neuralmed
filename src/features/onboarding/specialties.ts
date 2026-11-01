// Medical specialties for practice/member setup (values are stable ASCII
// slugs — `visit_types.specialty` matches `members.specialty` by these).
// Every value except "alta" is a code from the specialty catalogue
// (db/seeds/specialty-ro.ts), the same codes the specialty templates and
// `appliesTo` use (#168).
// Cardiology first: the pilot practice. Extend freely; free text is
// deliberately avoided so the multi-physician eligibility match never
// breaks on spelling.
export const SPECIALTIES = [
  { value: "cardiologie", label: "Cardiologie" },
  { value: "medicina_interna", label: "Medicină internă" },
  { value: "medicina_familie", label: "Medicină de familie" },
  { value: "dermatovenerologie", label: "Dermatovenerologie" },
  { value: "endocrinologie", label: "Endocrinologie" },
  { value: "diabet", label: "Diabet și boli de nutriție" },
  { value: "gastroenterologie", label: "Gastroenterologie" },
  { value: "neurologie", label: "Neurologie" },
  { value: "pediatrie", label: "Pediatrie" },
  { value: "obstetrica_ginecologie", label: "Obstetrică-ginecologie" },
  { value: "oftalmologie", label: "Oftalmologie" },
  { value: "orl", label: "ORL" },
  { value: "ortopedie_traumatologie", label: "Ortopedie și traumatologie" },
  { value: "psihiatrie", label: "Psihiatrie" },
  { value: "pneumologie", label: "Pneumologie" },
  { value: "reumatologie", label: "Reumatologie" },
  { value: "urologie", label: "Urologie" },
  { value: "alta", label: "Altă specialitate" },
] as const;

export type SpecialtyValue = (typeof SPECIALTIES)[number]["value"];

/** «medicina_familie» → «Medicină de familie»; an unknown value as it is. */
export function specialtyLabel(value: string): string {
  if (value === "nespecificat") return "Nespecificat";
  return SPECIALTIES.find((s) => s.value === value)?.label ?? value;
}

export const SPECIALTY_VALUES = SPECIALTIES.map((s) => s.value) as [
  SpecialtyValue,
  ...SpecialtyValue[],
];

// Spellings saved before #168: the old slugs and the free-text labels some
// rows carry. Migration 0137 rewrites the stored ones; this catches what
// still arrives from elsewhere (an invitation's Clerk metadata).
const LEGACY_SPECIALTY: Record<string, SpecialtyValue> = {
  medicina_de_familie: "medicina_familie",
  dermatologie: "dermatovenerologie",
  diabet_si_nutritie: "diabet",
  ortopedie: "ortopedie_traumatologie",
};

function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

/** The catalogue code for a stored or incoming specialty; an unknown value
 *  is returned as it is, a blank one as null. */
export function normalizeSpecialty(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const folded = fold(value);
  const byValue = SPECIALTIES.find((s) => s.value === folded);
  if (byValue) return byValue.value;
  if (folded in LEGACY_SPECIALTY) return LEGACY_SPECIALTY[folded];
  const byLabel = SPECIALTIES.find((s) => fold(s.label) === folded);
  return byLabel ? byLabel.value : value;
}
