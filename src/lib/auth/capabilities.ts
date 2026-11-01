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
// assistants qualify; a receptionist (calendar and Datele de identitate) and a pure admin do not.
export const canClinical = (c: MemberCaps) =>
  c.clinicalRole === "physician" || c.clinicalRole === "assistant";

// Shared calendar / appointments: physicians, assistants, receptionists AND
// an admin without a clinical role (spec #1, D19: in a small cabinet the
// owner works the front desk). Only a member with no role and no admin right
// is left out. Kept separate from canClinical: scheduling never opens
// clinical records.
export const canSchedule = (c: MemberCaps) => c.clinicalRole !== "none" || c.isAdmin;

/** What a member not yet given a role is told, wherever they are refused (calendar, patients). */
export const NO_ROLE_YET = "Contul dumneavoastră nu are încă un rol în cabinet.";

// Mesaje with the patients (ticket #90): the Recepție and the Admini. They are
// administrative, not clinical, and the clinical staff does not read them.
export const canMessage = (c: MemberCaps) => c.clinicalRole === "receptionist" || c.isAdmin;

// Signing clinical content: scribe capture/review/confirm, prescriptions.
export const isPhysician = (c: MemberCaps) => c.clinicalRole === "physician";

// Which pages a member opens. The sidebar and the page guards both use
// these, so the menu and direct URLs always agree.
//
//   Administrator + medic   everything
//   Medic                    everything except Organizație
//   Asistent                 Azi, Programări, Pacienți, Documentație, Profil
//   Recepție                 Azi, Programări, Pacienți (identitate), Mesaje, Documentație, Profil
//   Administrator (no role)  Azi, Programări, Pacienți (identitate), Mesaje, Formulare, Rapoarte, Organizație, Documentație, Profil
//
// Every admin also opens Mesaje.
//   No role, no admin        Documentație, Profil
//
// Documentație and Profil are open to everyone. Suport (#224): every admin
// in the main app; in the demo every visitor, whatever the persona, since the
// personas are fictional and the sesizare comes from the real person (#228).
export type AppPage =
  | "today"
  | "appointments"
  | "patients"
  | "messages"
  | "medications"
  | "forms"
  | "reports"
  | "organization"
  | "support";

export function canOpen(c: MemberCaps, page: AppPage): boolean {
  switch (page) {
    case "today":
      // Every member who works the day (#38): the physician their own, the
      // front desk the whole cabinet's (todayView).
      return canSchedule(c);
    case "reports":
      return isPhysician(c) || canManage(c);
    case "appointments":
      return canSchedule(c);
    case "patients":
      // The list and Datele de identitate are open to every working member
      // (spec #1, D18): anyone with a role, or an admin. A member not yet
      // given a role sees no patient register. The clinical tabs are gated
      // on the server, per read.
      return canSchedule(c);
    case "messages":
      return canMessage(c);
    case "medications":
      return isPhysician(c) || (canClinical(c) && canManage(c));
    case "forms":
      return isPhysician(c) || canManage(c);
    case "organization":
      return canManage(c);
    case "support":
      return canManage(c) || process.env.NEXT_PUBLIC_DEMO_MODE === "1";
  }
}

/**
 * What Azi shows a member (#38): a physician their own appointments and the
 * drafts they owe; everyone else (Recepție, Asistentă, an admin without a
 * clinical role) the whole cabinet's day and the forms still to complete.
 */
export function todayView(c: MemberCaps): { scope: "own" | "cabinet"; drafts: boolean; formsToComplete: boolean } {
  return isPhysician(c)
    ? { scope: "own", drafts: true, formsToComplete: false }
    : { scope: "cabinet", drafts: false, formsToComplete: true };
}

/** Where a member lands: Azi when they have it, else their first page. */
export function homeFor(c: MemberCaps): string {
  if (canOpen(c, "today")) return "/dashboard";
  if (canOpen(c, "appointments")) return "/appointments";
  return "/documentatie";
}

// „Contul meu” (#171): what a member may do with the account and the cabinet.
// The titular is the cabinet's creator (Clerk role org:owner; the „owner”
// persona in the demo).
//
//   Abonament                       every admin
//   Exporting the cabinet's data    the titular only
//   Closing the cabinet             the titular, on request (office@neuralmed.io);
//                                   there is no button in the app
//   Deleting one's own account      every member except the titular, whose
//                                   account closes with the cabinet
//   Adding or removing members      admins, in Organizație › Membri; the
//                                   titular cannot be removed
//
// Documented for users in content/docs/configurare-cabinet/export-si-stergere-date.mdx.
export type AccountRights = {
  billing: boolean;
  exportData: boolean;
  deleteOwnAccount: boolean;
};

export function accountRights(c: { isAdmin: boolean; isOwner: boolean }): AccountRights {
  return {
    billing: c.isAdmin,
    exportData: c.isOwner,
    deleteOwnAccount: !c.isOwner,
  };
}
