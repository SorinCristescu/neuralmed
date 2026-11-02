// The jurnalul emailurilor's vocabulary (ticket #68), shared by the sender,
// the log and Platformă › Emailuri. A new e-mail to a Pacient adds its kind
// here and its label below.

export const PATIENT_EMAIL_KINDS = [
  "form_invitation",
  "form_reminder",
  "appointment_reminder",
  "appointment_confirmation",
  "appointment_moved",
  "appointment_cancelled",
  "message_reply",
  "document_new",
  "lab_results_new",
  "physician_note",
  "followup_invite",
  "recall",
  "teleconsult_not_held",
] as const;
export type PatientEmailKind = (typeof PATIENT_EMAIL_KINDS)[number];

export const PATIENT_EMAIL_KIND_LABEL: Record<PatientEmailKind, string> = {
  form_invitation: "Invitație la formulare",
  form_reminder: "Memento formulare",
  appointment_reminder: "Memento programare",
  appointment_confirmation: "Confirmare programare",
  appointment_moved: "Programare mutată",
  appointment_cancelled: "Programare anulată",
  document_new: "Document nou",
  lab_results_new: "Rezultate de analize",
  physician_note: "Notă de la medic",
  followup_invite: "Follow-up",
  recall: "E timpul pentru control",
  message_reply: "Răspuns la mesaj",
  teleconsult_not_held: "Teleconsultație neefectuată",
};

export const PATIENT_EMAIL_OUTCOMES = ["sent", "failed", "skipped"] as const;
export type PatientEmailOutcome = (typeof PATIENT_EMAIL_OUTCOMES)[number];

export const PATIENT_EMAIL_OUTCOME_LABEL: Record<PatientEmailOutcome, string> = {
  sent: "Trimis",
  failed: "Eșuat",
  skipped: "Omis (demo)",
};

/** Why a row is not "sent", in words: no_key, http_<status>, network, demo_address, demo_cap. */
export function patientEmailErrorLabel(error: string | null): string | null {
  if (!error) return null;
  if (error === "no_key") return "Lipsește cheia Resend";
  if (error === "network") return "Resend nu a răspuns";
  if (error === "demo_address") return "Adresă de test, nu se trimite din demo";
  if (error === "demo_cap") return "Limita zilnică de emailuri a demo-ului";
  const http = /^http_(\d{3})$/.exec(error);
  if (http) return `Resend a refuzat (HTTP ${http[1]})`;
  return error;
}
