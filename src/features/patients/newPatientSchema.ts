import { z } from "zod";

import { isMinorOn } from "@/features/patients/match";
import { GUARDIAN_RELATIONS, statedBirthDate } from "@/features/patients/minor";

// What «Pacient nou» sends, from the Pacienți list and the booking dialog
// alike (spec #1, D5, D9, D10): Câmpurile minime, then what can wait. A phone
// is required unless «Fără telefon» was ticked. A minor — by the CNP or the
// birth date — comes with an Aparținător, whose phone is the child's.

export const guardianSchema = z.object({
  name: z.string().trim().min(3).max(160),
  relation: z.enum(GUARDIAN_RELATIONS),
  phone: z.string().trim().min(3).max(32),
});

export const MINOR_NEEDS_GUARDIAN = "Pacientul este minor: completați aparținătorul (nume, relație, telefon).";

export const newPatientSchema = z
  .object({
    firstName: z.string().trim().min(1, "Prenumele este obligatoriu.").max(120, "Prenume prea lung."),
    familyName: z.string().trim().min(1, "Numele este obligatoriu.").max(120, "Nume prea lung."),
    phone: z.string().trim().max(32).optional().nullable(),
    /** «Fără telefon»: the patient has no phone; they get no messages. */
    noPhone: z.boolean().optional(),
    email: z.union([z.email("Adresă de email invalidă.").max(255), z.literal("")]).optional().nullable(),
    cnp: z.string().trim().max(13).optional().nullable(),
    dateOfBirth: z.union([z.iso.date(), z.literal("")]).optional().nullable(),
    /** A minor's Aparținător (D10). */
    guardian: guardianSchema.optional().nullable(),
    /** The person said: a new patient, not the one already there. */
    confirmedNew: z.boolean().optional(),
  })
  .refine((v) => !isMinorOn(statedBirthDate(v)) || Boolean(v.guardian), {
    message: MINOR_NEEDS_GUARDIAN,
    path: ["guardian"],
  })
  .refine((v) => v.noPhone || Boolean(v.phone?.trim()) || Boolean(v.guardian?.phone), {
    message: "Telefonul este obligatoriu (sau bifați «Fără telefon»).",
    path: ["phone"],
  });

export type NewPatientInput = z.input<typeof newPatientSchema>;

/** The patients module's NewPerson for a validated form. */
export function personFrom(p: z.output<typeof newPatientSchema>) {
  const minor = isMinorOn(statedBirthDate(p));
  const guardian = minor && p.guardian ? p.guardian : null;
  return {
    name: `${p.firstName} ${p.familyName}`,
    firstName: p.firstName,
    familyName: p.familyName,
    // A minor's phone is the Aparținător's unless one of their own was typed.
    phone: p.noPhone ? null : p.phone?.trim() || guardian?.phone || null,
    email: p.email || null,
    cnp: p.cnp || null,
    dateOfBirth: p.dateOfBirth || null,
    guardian,
  };
}
