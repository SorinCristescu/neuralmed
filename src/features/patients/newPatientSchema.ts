import { z } from "zod";

import { isMinorOn } from "@/features/patients/match";
import { GUARDIAN_RELATIONS, MINOR_NEEDS_GUARDIAN, statedBirthDate } from "@/features/patients/minor";
import { EMAIL_REQUIRED, NO_EMAIL_REASON_REQUIRED } from "@/features/patients/noEmail";

export { EMAIL_REQUIRED, MINOR_NEEDS_GUARDIAN, NO_EMAIL_REASON_REQUIRED };

// What «Pacient nou» sends, from the Pacienți list and the booking dialog
// alike (spec #1, D5, D9, D10): Câmpurile minime, then what can wait. A phone
// is required unless «Fără telefon» was ticked, an email unless «Fără email»
// was ticked with a reason (#75). A minor — by the CNP or the birth date —
// comes with an Aparținător, whose phone is the child's and whose own email
// (0121) receives every email about the child.

export const guardianSchema = z.object({
  name: z.string().trim().min(3).max(160),
  relation: z.enum(GUARDIAN_RELATIONS),
  phone: z.string().trim().min(3).max(32),
  email: z.union([z.email("Emailul aparținătorului nu este valid.").max(255), z.literal("")]).optional().nullable(),
});


export const newPatientSchema = z
  .object({
    firstName: z.string().trim().min(1, "Prenumele este obligatoriu.").max(120, "Prenume prea lung."),
    familyName: z.string().trim().min(1, "Numele este obligatoriu.").max(120, "Nume prea lung."),
    phone: z.string().trim().max(32).optional().nullable(),
    /** «Fără telefon»: the patient has no phone; they get no messages. */
    noPhone: z.boolean().optional(),
    email: z.union([z.email("Adresă de email invalidă.").max(255), z.literal("")]).optional().nullable(),
    /** «Fără email» (#75): the patient truly has no email; they get nothing automatically. */
    noEmail: z.boolean().optional(),
    /** Why, as Recepția writes it; shown on the Fișă. */
    noEmailReason: z.string().trim().max(200, "Motiv prea lung.").optional().nullable(),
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
  })
  .refine((v) => v.noEmail || Boolean(v.email?.trim()) || Boolean(v.guardian?.email?.trim()), {
    message: EMAIL_REQUIRED,
    path: ["email"],
  })
  .refine((v) => !v.noEmail || Boolean(v.noEmailReason?.trim()), {
    message: NO_EMAIL_REASON_REQUIRED,
    path: ["noEmailReason"],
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
    email: p.noEmail ? null : p.email || null,
    noEmailReason: p.noEmail ? p.noEmailReason?.trim() || null : null,
    cnp: p.cnp || null,
    dateOfBirth: p.dateOfBirth || null,
    guardian,
  };
}
