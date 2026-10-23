import { whose } from "@/features/patients/messageSubject";

// The lab-results text (TASK-094): AVAILABILITY ONLY — no test name, no
// value, no interpretation. About a minor it names the child for the
// Aparținător reading it (spec #1, D10).
export function labAvailabilityBody(practiceName: string, forChild?: string | null): string {
  return (
    `${practiceName}: rezultatele analizelor ${whose(forChild)} au fost înregistrate ` +
    `și verificate de medic. Pentru interpretare și recomandări, programați o ` +
    `consultație sau contactați cabinetul. Mesaj automat — nu răspundeți cu ` +
    `întrebări medicale aici.`
  );
}
