import "server-only";

import { currentUser } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import type { SupportSender } from "@/features/support/server/tickets";
import { canOpen } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";

/**
 * The signed-in cabinet admin as a Suport sender (#224), or null for a member
 * who may not open Suport. The name is the member's name in the cabinet; the
 * e-mail is their Clerk address, where the platform's replies go (#227).
 */
export async function cabinetSender(): Promise<(SupportSender & { source: "cabinet" }) | null> {
  const ctx = await getPracticeContext();
  if (!canOpen(ctx, "support") || !ctx.clerkUserId) return null;
  const [member, user] = await Promise.all([
    db1.query.members.findFirst({ where: eq(members.id, ctx.memberId), columns: { displayName: true } }),
    currentUser(),
  ]);
  return {
    source: "cabinet",
    practiceId: ctx.practiceId,
    memberId: ctx.memberId,
    clerkUserId: ctx.clerkUserId,
    name: member?.displayName || user?.fullName || "Administrator",
    email: user?.primaryEmailAddress?.emailAddress ?? null,
  };
}
