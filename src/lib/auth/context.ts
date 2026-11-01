import { auth, clerkClient } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import {
  upsertMember,
  upsertPractice,
} from "@/features/onboarding/server/sync";
import { memberAccess } from "@/features/members/access";
import type { ClinicalRole } from "@/lib/auth/capabilities";
import { getDemoPracticeContext } from "@/lib/demo/cabinet";
import { isDemo } from "@/lib/demo/mode";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

export type PracticeContext = {
  practiceId: string;
  memberId: string;
  isAdmin: boolean;
  clinicalRole: ClinicalRole;
  // Audit identity (audit.access_log.actor_clerk_id). Optional because
  // worker paths (Inngest, webhooks) construct contexts without a Clerk
  // session — the audit layer records "system" for those.
  clerkUserId?: string;
  // EXPLICIT member-less brand, set only by systemPracticeContext. The
  // audit layer records no member ONLY for branded contexts — an
  // accidentally-empty memberId without the brand still fails closed on
  // the audit uuid cast before any PHI is touched.
  system?: true;
};

// Member-less SYSTEM actor (TASK-051): channel webhooks and their agent act
// for a practice, not a member. The empty member fields become empty RLS
// session variables (NULLIF-guarded in every policy), so member/role-scoped
// policies deny — this context reaches only practice-scoped tables
// (conversations, patients-as-registrar). Audited as actor "system".
export function systemPracticeContext(practiceId: string): PracticeContext {
  return {
    practiceId,
    memberId: "",
    isAdmin: false,
    clinicalRole: "none",
    system: true,
  };
}

// Resolves the caller's practice context from Clerk (active org + user) and
// the tier1 mirror rows. Webhooks are the primary sync path (TASK-008), but
// they are not a guarantee — orgs created before the webhook endpoint
// existed, missed deliveries, replays — so a missing mirror row SELF-HEALS
// here: fetch the truth from Clerk's backend API and run the same
// idempotent upserts the webhook uses. Throws only when unauthenticated or
// when Clerk itself doesn't know the org/user.
export async function getPracticeContext(): Promise<PracticeContext> {
  // Demo deployment: the caller acts as a persona of their demo cabinet
  // (docs/plans/cabinet-demo.md). Never reached in production.
  if (isDemo()) return getDemoPracticeContext();
  const { userId, orgId, orgRole } = await auth();
  if (!userId || !orgId) {
    throw new Error("Unauthenticated or no active practice");
  }

  let practice = await db1.query.practices.findFirst({
    where: eq(practices.clerkOrgId, orgId),
  });
  if (!practice) {
    const clerk = await clerkClient();
    const org = await clerk.organizations.getOrganization({
      organizationId: orgId,
    });
    await upsertPractice({ clerkOrgId: orgId, name: org.name });
    practice = await db1.query.practices.findFirst({
      where: eq(practices.clerkOrgId, orgId),
    });
  }
  if (!practice) {
    throw new Error("Practice sync failed (Clerk org lookup)");
  }

  let member = await db1.query.members.findFirst({
    where: and(
      eq(members.practiceId, practice.id),
      eq(members.clerkUserId, userId),
    ),
  });
  if (!member) {
    const clerk = await clerkClient();
    const user = await clerk.users.getUser(userId);
    const displayName =
      user.fullName || user.primaryEmailAddress?.emailAddress || "Membru";
    await upsertMember({
      clerkOrgId: orgId,
      clerkUserId: userId,
      clerkRole: orgRole ?? "org:member",
      displayName,
    });
    member = await db1.query.members.findFirst({
      where: and(
        eq(members.practiceId, practice.id),
        eq(members.clerkUserId, userId),
      ),
    });
  }
  if (!member) {
    throw new Error("Member sync failed (Clerk membership lookup)");
  }

  const { isAdmin } = memberAccess(member);
  return {
    practiceId: practice.id,
    memberId: member.id,
    isAdmin,
    clinicalRole: member.role as ClinicalRole, // DB column `role` holds the clinical function
    clerkUserId: userId,
  };
}
