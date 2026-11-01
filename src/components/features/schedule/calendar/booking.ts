import { newPatientInput } from "@/components/features/patients/NewPatientFields";
import type { bookAppointment } from "@/features/schedule/server/actions";
import type { CalendarPhysician, CalendarVisitType } from "@/features/schedule/server/appointments";

import type { PatientChoice } from "./PatientPicker";

// What «Programare nouă» and «Pacient sosit» share besides the patient form
// itself (spec #1, US 16: one form wherever a patient is booked).

export type BookingPatientInput = Parameters<typeof bookAppointment>[0]["patient"];

/** What a booking action gets for the picker's state, or null when incomplete. */
export function patientInput(choice: PatientChoice): BookingPatientInput | null {
  if (choice.kind === "chosen") return { patientId: choice.patient.id };
  if (choice.kind !== "new") return null;
  return newPatientInput(choice.fields);
}

/**
 * «Da, e aceeași persoană»: the booking goes on that patient, with the email
 * (or «Fără email») typed for the new one, filled in only where they have none.
 */
export function sameAsCandidate(choice: PatientChoice, patientId: string): BookingPatientInput {
  const typed = patientInput(choice);
  if (!typed || !("firstName" in typed)) return { patientId };
  return { patientId, email: typed.email, noEmail: typed.noEmail, noEmailReason: typed.noEmailReason };
}

/** The physicians who can take the visit type: same specialty, as the slot engine. */
export function eligiblePhysicians(
  physicians: CalendarPhysician[],
  visitType: CalendarVisitType | undefined,
): CalendarPhysician[] {
  // A suspended physician takes no new bookings (#178).
  const bookable = physicians.filter((p) => !p.suspended);
  return visitType ? bookable.filter((p) => p.specialty === visitType.specialty) : bookable;
}
