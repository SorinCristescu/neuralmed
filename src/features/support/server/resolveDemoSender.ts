import "server-only";

import { clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { demoSenderFrom } from "@/features/support/demo-sender";
import type { SupportSender } from "@/features/support/server/tickets";
import { isSuperAdmin } from "@/lib/auth/platform-capabilities";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

/**
 * Production's own reading of a demo visitor (#228): the shared Clerk user,
 * and the real cabinet behind their organization when they really belong to
 * it. Nothing the demo sends besides the ids is trusted.
 */
export async function resolveDemoSender(clerkUserId: string, orgId: string | null): Promise<SupportSender | null> {
  const clerk = await clerkClient();
  const user = await clerk.users.getUser(clerkUserId).catch(() => null);
  if (!user) return null;
  let orgPractice: string | null = null;
  if (orgId) {
    const memberships = await clerk.users.getOrganizationMembershipList({ userId: clerkUserId, limit: 100 }).catch(() => null);
    if (memberships?.data.some((m) => m.organization.id === orgId)) {
      const [p] = await db1.select({ id: practices.id }).from(practices).where(eq(practices.clerkOrgId, orgId)).limit(1);
      orgPractice = p?.id ?? null;
    }
  }
  return demoSenderFrom({
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.primaryEmailAddress?.emailAddress ?? null,
      publicMetadata: user.publicMetadata,
    },
    superAdmin: isSuperAdmin(user.id),
    orgPractice,
  });
}
