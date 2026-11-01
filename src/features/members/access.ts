// Member status and admin grants (7.12, #178): the rules, free of the DB and
// of Clerk, so the server cores and the nightly job share one definition.

import type { ClinicalRole } from "@/lib/auth/capabilities";

export type MemberStatus = "active" | "suspended";

export type AdminGrant = { isAdmin: boolean; adminUntil: Date | null; status: MemberStatus };

/** Admin rights in force now: granted, not lapsed, and the member not suspended. */
export function isEffectiveAdmin(m: AdminGrant, now: Date = new Date()): boolean {
  if (!m.isAdmin || m.status !== "active") return false;
  return m.adminUntil === null || m.adminUntil.getTime() > now.getTime();
}

export type MemberChange = {
  clinicalRole?: { role: ClinicalRole; specialty?: string };
  /** `until` null = permanent admin; ignored when isAdmin is false. */
  admin?: { isAdmin: boolean; until: Date | null };
  status?: MemberStatus;
};

export type MemberChangeInput = {
  caller: { memberId: string; isAdmin: boolean };
  target: { id: string; isOwner: boolean; isAdmin: boolean; adminUntil: Date | null; status: MemberStatus };
  change: MemberChange;
  /** Permanent, active admins of the cabinet other than the target. */
  otherPermanentAdmins: number;
  now: Date;
};

export type MemberChangeCheck =
  | { ok: true }
  | { ok: false; code: "FORBIDDEN" | "VALIDATION"; message: string };

const LAST_ADMIN = "Cabinetul trebuie să aibă cel puțin un administrator permanent activ.";

export function checkMemberChange({ caller, target, change, otherPermanentAdmins, now }: MemberChangeInput): MemberChangeCheck {
  if (!caller.isAdmin) {
    return { ok: false, code: "FORBIDDEN", message: "Doar administratorul modifică membrii." };
  }

  if (change.clinicalRole?.role === "physician" && !change.clinicalRole.specialty) {
    return { ok: false, code: "VALIDATION", message: "Specialitatea este obligatorie pentru medici." };
  }

  const suspending = change.status === "suspended" && target.status !== "suspended";
  const nextStatus = change.status ?? target.status;
  if (suspending) {
    if (target.isOwner) {
      return { ok: false, code: "FORBIDDEN", message: "Titularul cabinetului nu poate fi suspendat." };
    }
    if (target.id === caller.memberId) {
      return { ok: false, code: "FORBIDDEN", message: "Nu vă puteți suspenda propriul cont." };
    }
  }

  if (change.admin) {
    const { isAdmin, until } = change.admin;
    if (isAdmin && nextStatus === "suspended") {
      return { ok: false, code: "VALIDATION", message: "Un membru suspendat nu poate fi administrator." };
    }
    if (isAdmin && until && until.getTime() <= now.getTime()) {
      return { ok: false, code: "VALIDATION", message: "Data de expirare trebuie să fie în viitor." };
    }
  }

  // The cabinet keeps at least one permanent, active admin besides any
  // grant that lapses: a target who is one now must stay one, or another must exist.
  const targetIsPermanentAdmin = target.isAdmin && target.adminUntil === null && target.status === "active";
  const nextAdmin = change.admin ? change.admin.isAdmin && nextStatus === "active" : target.isAdmin && nextStatus === "active";
  const nextPermanent = nextAdmin && (change.admin ? change.admin.until === null : target.adminUntil === null);
  if (targetIsPermanentAdmin && !nextPermanent && otherPermanentAdmins === 0) {
    return { ok: false, code: "FORBIDDEN", message: LAST_ADMIN };
  }

  return { ok: true };
}

// A suspended member (#178) reaches no page or action of the cabinet; the
// (practice) layout shows them the „Acces suspendat” screen instead.
export class MemberSuspendedError extends Error {
  constructor(message = "Accesul la acest cabinet este suspendat.") {
    super(message);
    this.name = "MemberSuspendedError";
  }
}

/** The member row → context fields every resolver shares (#178). */
export function memberAccess(row: {
  status: string;
  isAdmin: boolean;
  adminUntil: Date | null;
}): { isAdmin: boolean } {
  const status = row.status as MemberStatus;
  if (status === "suspended") throw new MemberSuspendedError();
  // A temporary grant past its date is no grant, even before the nightly
  // job clears it or a late Clerk webhook re-mirrors the old role.
  return { isAdmin: isEffectiveAdmin({ isAdmin: row.isAdmin, adminUntil: row.adminUntil, status }) };
}
