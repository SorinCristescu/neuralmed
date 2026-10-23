import { isMinorOn } from "@/features/patients/match";
import { splitPatientName } from "@/lib/patient-name";

// Who a message about a patient speaks to (spec #1, D10). A minor — by birth
// date, or anyone recorded with an Aparținător — is written about, not to: the
// message goes to the Aparținător's phone and names the child («Programarea
// pentru Andrei…»). An adult: null, and the messages stay as they are.

export type MessageSubject = { child: string; guardianName: string | null } | null;

/** «pentru Andrei» about a minor, «dumneavoastră» to an adult. */
export function whose(forChild: string | null | undefined): string {
  return forChild ? `pentru ${forChild}` : "dumneavoastră";
}

export type SubjectPatient = {
  firstName: string | null;
  fullName: string;
  dateOfBirth: string | Date | null;
  guardian: { name?: string | null } | null;
};

export function messageSubject(p: SubjectPatient, now: Date = new Date()): MessageSubject {
  if (!p.guardian && !isMinorOn(p.dateOfBirth, now)) return null;
  const child = p.firstName?.trim() || splitPatientName(p.fullName).firstName;
  return { child, guardianName: p.guardian?.name?.trim() || null };
}
