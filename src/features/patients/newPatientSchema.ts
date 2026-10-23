import { z } from "zod";

// What «Pacient nou» sends, from the Pacienți list and the booking dialog
// alike (spec #1, D5, D9): Câmpurile minime, then what can wait. A phone is
// required unless «Fără telefon» was ticked.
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
    /** The person said: a new patient, not the one already there. */
    confirmedNew: z.boolean().optional(),
  })
  .refine((v) => v.noPhone || Boolean(v.phone?.trim()), {
    message: "Telefonul este obligatoriu (sau bifați «Fără telefon»).",
    path: ["phone"],
  });

export type NewPatientInput = z.input<typeof newPatientSchema>;

/** The patients module's NewPerson for a validated form. */
export function personFrom(p: z.output<typeof newPatientSchema>) {
  return {
    name: `${p.firstName} ${p.familyName}`,
    firstName: p.firstName,
    familyName: p.familyName,
    phone: p.noPhone ? null : (p.phone ?? null),
    email: p.email || null,
    cnp: p.cnp || null,
    dateOfBirth: p.dateOfBirth || null,
  };
}
