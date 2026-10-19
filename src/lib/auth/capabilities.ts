export type ClinicalRole =
  | "physician"
  | "assistant"
  | "receptionist"
  | "none";

export type MemberCaps = {
  isAdmin: boolean;
  clinicalRole: ClinicalRole;
};

// Business/management surface: org settings, invites, member roles.
export const canManage = (c: MemberCaps) => c.isAdmin;

// Clinical surface: patients, medications, clinical records. Physicians and
// assistants qualify; a receptionist (calendar-only) and a pure admin do not.
export const canClinical = (c: MemberCaps) =>
  c.clinicalRole === "physician" || c.clinicalRole === "assistant";

// Shared calendar / appointments: physicians, assistants AND receptionists —
// everyone with a clinical function except a pure admin. Kept separate from
// canClinical: a receptionist schedules but never touches clinical records.
export const canSchedule = (c: MemberCaps) => c.clinicalRole !== "none";

// Signing clinical content: scribe capture/review/confirm, prescriptions.
export const isPhysician = (c: MemberCaps) => c.clinicalRole === "physician";

// An assistant without admin rights works only in Programări, Pacienți,
// Documentație and Profil: no Azi, Medicație, Formulare, Rapoarte or
// Organizație. Their home is the calendar.
export const isAssistantOnly = (c: MemberCaps) =>
  c.clinicalRole === "assistant" && !c.isAdmin;
export const ASSISTANT_HOME = "/appointments";
