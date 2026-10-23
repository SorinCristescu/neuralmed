import type { PatientCandidate } from "@/features/patients/server/identity";

/** One line a person tells two patients apart by: phone and birth date. */
export function describePatient(p: PatientCandidate): string {
  const parts = [p.phone ?? "fără telefon"];
  if (p.dateOfBirth) {
    const [y, m, d] = p.dateOfBirth.split("-");
    parts.push(`n. ${d}.${m}.${y}`);
  }
  return parts.join(" · ");
}
