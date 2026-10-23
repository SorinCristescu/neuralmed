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

/** The physicians who can take the visit type: same specialty, as the slot engine. */
export function eligiblePhysicians(
  physicians: CalendarPhysician[],
  visitType: CalendarVisitType | undefined,
): CalendarPhysician[] {
  return visitType ? physicians.filter((p) => p.specialty === visitType.specialty) : physicians;
}
