// What stops until the patient portal (plan-unic.md, etapa 2). There is no
// WhatsApp any more (ADR-0002), so after the visit nothing reaches the
// patient: no follow-up, no visit summary, no lab notice, no message from the
// assistant. The screens say so in these words instead of offering a send
// that does nothing.

export const FOLLOWUP_IN_PORTAL_RO = "Follow-up-ul vine în portal.";
export const SUMMARY_IN_PORTAL_RO = "Rezumatul consultației pentru pacient vine în portal.";
// The portal has the lab results now (#91): only the confirmed values reach
// it, and the patient is told by e-mail, without any value.
export const LAB_NOTICE_IN_PORTAL_RO =
  "Doar valorile confirmate ajung în portalul pacientului. Pacientul este anunțat pe email, fără valori.";
export const PATIENT_MESSAGE_IN_PORTAL_RO =
  "Mesajele către pacienți vin în portal. Până atunci, Recepția îl poate suna pe pacient.";
