// Medical specialties for practice/member setup (values are stable ASCII
// slugs — `visit_types.specialty` matches `members.specialty` by these).
// Cardiology first: the pilot practice. Extend freely; free text is
// deliberately avoided so the multi-physician eligibility match never
// breaks on spelling.
export const SPECIALTIES = [
  { value: "cardiologie", label: "Cardiologie" },
  { value: "medicina_interna", label: "Medicină internă" },
  { value: "medicina_de_familie", label: "Medicină de familie" },
  { value: "dermatologie", label: "Dermatologie" },
  { value: "endocrinologie", label: "Endocrinologie" },
  { value: "diabet_si_nutritie", label: "Diabet și boli de nutriție" },
  { value: "gastroenterologie", label: "Gastroenterologie" },
  { value: "neurologie", label: "Neurologie" },
  { value: "pediatrie", label: "Pediatrie" },
  { value: "obstetrica_ginecologie", label: "Obstetrică-ginecologie" },
  { value: "oftalmologie", label: "Oftalmologie" },
  { value: "orl", label: "ORL" },
  { value: "ortopedie", label: "Ortopedie și traumatologie" },
  { value: "psihiatrie", label: "Psihiatrie" },
  { value: "pneumologie", label: "Pneumologie" },
  { value: "reumatologie", label: "Reumatologie" },
  { value: "urologie", label: "Urologie" },
  { value: "alta", label: "Altă specialitate" },
] as const;

export type SpecialtyValue = (typeof SPECIALTIES)[number]["value"];

export const SPECIALTY_VALUES = SPECIALTIES.map((s) => s.value) as [
  SpecialtyValue,
  ...SpecialtyValue[],
];
