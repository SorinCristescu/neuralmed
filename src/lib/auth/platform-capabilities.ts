import { telemedicineEnabled } from "@/features/telemedicine/eligibility";

export type PlatformRole = "marketer" | "sales" | "financial";

export const PLATFORM_ROLE_LABEL: Record<PlatformRole, string> = {
  marketer: "Marketing",
  sales: "Vânzări",
  financial: "Financiar",
};

// superAdmin identity lives in an env allowlist, never in the DB. It is
// not grantable from inside the app. Pure (env-only) so it stays testable
// without the Clerk/DB imports platform-context.ts pulls in.
function superAdminIds(): string[] {
  return (process.env.SUPERADMIN_CLERK_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isSuperAdmin(clerkUserId: string | null | undefined): boolean {
  return !!clerkUserId && superAdminIds().includes(clerkUserId);
}

export type PlatformCaps = {
  isSuperAdmin: boolean;
  clients: boolean; // organizations directory
  users: boolean; // account directory
  billing: boolean; // M3
  campaigns: boolean; // M4 (CRM / marketing)
  databases: boolean; // M2 (reference-data operations)
  workflows: boolean; // Automatizări (docs/plans/automatizari.md)
  reception: boolean; // Configurare recepție (docs/plans/receptie-ai-v2.md §11)
  support: boolean; // Suport: the cabinets' sesizări (docs/plans/suport-cabinete.md)
  telemedicine: boolean; // Teleconsultații (docs/plans/telemedicina.md)
};

// Derives what a platform staffer can see from superAdmin + their single
// platform role. superAdmin sees everything; each role a focused subset.
// Same `show(caps)` predicate shape the practice nav uses.
export function platformCaps(ctx: {
  isSuperAdmin: boolean;
  platformRole: PlatformRole | null;
}): PlatformCaps {
  const sa = ctx.isSuperAdmin;
  const r = ctx.platformRole;
  return {
    isSuperAdmin: sa,
    clients: sa || r === "sales" || r === "financial",
    users: sa || r === "sales" || r === "marketer",
    billing: sa || r === "financial",
    campaigns: sa || r === "marketer",
    databases: sa, // reference-data ops are superAdmin-only for now
    // Workflows read client data and can send e-mail: superAdmin-only until
    // the role mapping of plan step 26.
    workflows: sa,
    // The reception lab writes to the test cabinet and will edit the prompt
    // every cabinet's receptionist runs on: superAdmin-only.
    reception: sa,
    // Sales answers the cabinets and prospects (#225).
    support: sa || r === "sales",
    // Teleconsultații (#250): the cabinets that turned it on and the
    // specialties; hidden while the feature is off. Only superAdmin flips a
    // specialty switch (setTeleconsultSpecialty).
    telemedicine: (sa || r === "sales") && telemedicineEnabled(),
  };
}
