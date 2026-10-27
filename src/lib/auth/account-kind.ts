// Who an account is for (ticket #85): a patient, or a cabinet's staff. The
// choice is made at sign-up («Sunt pacient» / «Sunt cabinet sau medic»)
// and kept as `userType: "patient"` on the Clerk user: in the unsafe metadata
// when the person chose it, in the public metadata when a cabinet's
// registration created the account (#83). It only routes: what an account
// may see is still decided by its organization (staff) and its links to
// Pacienți (portal), never by this flag.

type Metadata = Record<string, unknown> | null | undefined;

export type AccountUser = { publicMetadata?: Metadata; unsafeMetadata?: Metadata } | null | undefined;

export const PATIENT_USER_TYPE = { userType: "patient" } as const;

export function isPatientAccount(user: AccountUser): boolean {
  return user?.publicMetadata?.userType === "patient" || user?.unsafeMetadata?.userType === "patient";
}

/**
 * Where a signed-in account lands: platform staff on the platform, a member
 * of a cabinet in the cabinet, a patient in the portal, anyone else on
 * /dashboard (which creates or chooses the cabinet).
 */
export function landingFor(a: { platformStaff: boolean; orgId: string | null | undefined; patient: boolean }): string {
  if (a.platformStaff) return "/platform/today";
  if (a.orgId) return "/dashboard";
  return a.patient ? "/portal" : "/dashboard";
}
