export type ClinicalRole = "physician" | "assistant" | "none";

export type MemberCaps = {
  isAdmin: boolean;
  clinicalRole: ClinicalRole;
};

// Business/management surface: org settings, invites, member roles.
export const canManage = (c: MemberCaps) => c.isAdmin;

// Clinical surface: patients, medications, the calendar. Physicians and
// assistants both qualify; a pure admin does not.
export const canClinical = (c: MemberCaps) => c.clinicalRole !== "none";

// Shared calendar: same set as clinical today (kept separate for intent).
export const canSchedule = (c: MemberCaps) => c.clinicalRole !== "none";

// Signing clinical content: scribe capture/review/confirm, prescriptions.
export const isPhysician = (c: MemberCaps) => c.clinicalRole === "physician";
