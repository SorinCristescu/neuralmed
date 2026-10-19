import type { FormField } from "@/features/forms/schema";

// Fields whose value is a nomenclature selection rather than text: icd10
// ({code, name}[]) and medication (MedicationLine[]). Client-safe — the manual
// note form renders pickers for them and the server validates them against
// tier1 before writing visit_diagnosis / prescription lines.
const CODED_SAFETY_TYPES = new Set(["icd10", "medication"]);

export function isCodedField(field: FormField): boolean {
  return Boolean(field.safetyType && CODED_SAFETY_TYPES.has(field.safetyType));
}
