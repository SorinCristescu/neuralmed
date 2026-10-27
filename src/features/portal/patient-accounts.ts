import { isDemo } from "@/lib/demo/mode";

// The switch for patient accounts (#83): on, a cabinet's registration creates
// the Cont de pacient and the e-mails' buttons lead into the portal (#86).
// Off in production until the captain turns it on; never on the demo (#95).
export function patientAccountsEnabled(): boolean {
  return process.env.PATIENT_ACCOUNTS_ENABLED === "1" && !isDemo();
}
