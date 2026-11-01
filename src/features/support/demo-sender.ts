import type { SupportSender } from "@/features/support/server/tickets";

// Who a demo visitor is (#228), decided by PRODUCTION from the shared Clerk
// user, never from what the demo sends: a superAdmin or a staff access
// (staff), a prospect whose access is still open (prospect, with the access
// id), or a member of a real cabinet trying its demo (org, with that
// cabinet). Anyone else is refused. Pure, so it is tested without Clerk.

type DemoAccessMeta = { kind?: string; accessId?: string; expiresAt?: string };

export function demoSenderFrom(input: {
  user: { id: string; fullName: string | null; email: string | null; publicMetadata: unknown } | null;
  superAdmin: boolean;
  /** The real cabinet behind the visitor's active organization, if they belong to it. */
  orgPractice: string | null;
  now?: Date;
}): (SupportSender & { source: "demo" }) | null {
  const { user } = input;
  if (!user) return null;
  const access = (user.publicMetadata as { demoAccess?: DemoAccessMeta } | null)?.demoAccess;
  const base = { source: "demo" as const, clerkUserId: user.id, name: user.fullName || user.email || "Vizitator demo", email: user.email };
  if (input.superAdmin || access?.kind === "staff") {
    return { ...base, demoKind: "staff", demoAccessId: null, practiceId: null };
  }
  if (access?.kind === "prospect") {
    const open = !access.expiresAt || new Date(access.expiresAt).getTime() > (input.now ?? new Date()).getTime();
    if (!open) return null;
    return { ...base, demoKind: "prospect", demoAccessId: access.accessId ?? null, practiceId: null };
  }
  if (input.orgPractice) {
    return { ...base, demoKind: "org", demoAccessId: null, practiceId: input.orgPractice };
  }
  return null;
}
