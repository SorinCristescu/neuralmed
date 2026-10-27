import { z } from "zod";

// The profile a patient fills in once, on an account made directly on
// neuralmed.io (ticket #85). It lives with the account, not in any Fișă: a
// cabinet's record is the cabinet's (ADR 0001). When the account is linked to
// a Pacient, the profile reaches that cabinet as a Propunere de modificare,
// which Recepția accepts or rejects; it never overwrites the Fișă.
//
// No CNP: an account holds nothing a cabinet has not seen yet that could
// identify someone else's record.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const optional = (max: number) => z.string().trim().max(max).optional().default("");

export const patientProfileSchema = z.object({
  firstName: z.string().trim().min(1, "Scrieți prenumele.").max(120, "Prenume prea lung."),
  familyName: z.string().trim().min(1, "Scrieți numele.").max(120, "Nume prea lung."),
  dateOfBirth: z
    .string()
    .trim()
    .refine((v) => DAY.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, "Alegeți data nașterii.")
    .refine((v) => v <= new Date().toISOString().slice(0, 10), "Data nașterii nu poate fi în viitor."),
  phone: z.string().trim().min(6, "Scrieți numărul de telefon.").max(32, "Număr de telefon prea lung."),
  addressLine: optional(200),
  addressCity: optional(120),
  addressCounty: optional(120),
});

export type PatientProfile = z.output<typeof patientProfileSchema>;
export type PatientProfileInput = z.input<typeof patientProfileSchema>;

/** The account's metadata keys: the profile, and the records it was proposed to. */
export const PROFILE_KEY = "nmPatientProfile";
export const PROPOSED_KEY = "nmProfileProposedTo";

/** The profile kept on the account, or null when there is none (or it is malformed). */
export function profileFromMetadata(meta: Record<string, unknown> | null | undefined): PatientProfile | null {
  const parsed = patientProfileSchema.safeParse(meta?.[PROFILE_KEY]);
  return parsed.success ? parsed.data : null;
}

/** The records (by Pacient id) the profile already went to as a proposal. */
export function proposedTo(meta: Record<string, unknown> | null | undefined): string[] {
  const v = meta?.[PROPOSED_KEY];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/** The Datele de identitate a proposal carries: only what was filled in. */
export function profileValues(p: PatientProfile): Record<string, string> {
  const values: Record<string, string> = {
    firstName: p.firstName,
    familyName: p.familyName,
    dateOfBirth: p.dateOfBirth,
    phone: p.phone,
  };
  for (const key of ["addressLine", "addressCity", "addressCounty"] as const) {
    if (p[key]) values[key] = p[key];
  }
  return values;
}
