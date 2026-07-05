import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

export type MemberRole = "physician" | "assistant" | "admin";

export type PracticeContext = {
  practiceId: string;
  memberId: string;
  memberRole: MemberRole;
};

// Resolves the caller's practice context from Clerk (active org + user) and
// the tier1 mirror rows. Throws when unauthenticated or not yet synced —
// callers never receive a partial context.
export async function getPracticeContext(): Promise<PracticeContext> {
  const { userId, orgId } = await auth();
  if (!userId || !orgId) {
    throw new Error("Unauthenticated or no active practice");
  }

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.clerkOrgId, orgId),
  });
  if (!practice) {
    throw new Error("Practice not synced yet (Clerk webhook pending)");
  }

  const member = await db1.query.members.findFirst({
    where: and(
      eq(members.practiceId, practice.id),
      eq(members.clerkUserId, userId),
    ),
  });
  if (!member) {
    throw new Error("Member not synced yet (Clerk webhook pending)");
  }

  return {
    practiceId: practice.id,
    memberId: member.id,
    memberRole: member.role as MemberRole,
  };
}
