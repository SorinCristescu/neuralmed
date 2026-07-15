import { auth, clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import {
  isSuperAdmin,
  type PlatformRole,
} from "@/lib/auth/platform-capabilities";
import { db1 } from "@/lib/db/tier1/client";
import { platformStaff } from "@/lib/db/tier1/schema";

export type PlatformContext = {
  clerkUserId: string;
  isSuperAdmin: boolean;
  // null when the person is superAdmin-only (env allowlist, no staff row).
  platformRole: PlatformRole | null;
};

// Resolves the caller's PLATFORM context from Clerk (user only — platform
// staff are keyed on user id, NOT an active org; a human may be both platform
// staff and a practice member). Returns null (fail closed) for anyone who is
// not superAdmin and not an active platform_staff row — a plain practice
// member must not even learn the plane exists.
//
// Self-heals like getPracticeContext: an invite is created keyed by email
// with a null clerk_user_id; on first sign-in we bind the id and activate the
// row. Robust to Clerk webhook ordering.
export async function getPlatformContext(): Promise<PlatformContext | null> {
  const { userId } = await auth();
  if (!userId) return null;

  if (isSuperAdmin(userId)) {
    return { clerkUserId: userId, isSuperAdmin: true, platformRole: null };
  }

  let staff = await db1.query.platformStaff.findFirst({
    where: eq(platformStaff.clerkUserId, userId),
  });

  if (!staff) {
    const clerk = await clerkClient();
    const user = await clerk.users.getUser(userId);
    const email = user.primaryEmailAddress?.emailAddress?.toLowerCase();
    if (email) {
      const invited = await db1.query.platformStaff.findFirst({
        where: eq(platformStaff.email, email),
      });
      // Only heal a genuinely-pending invite. Gating on status too means a row
      // the superAdmin suspended BEFORE the person's first sign-in stays
      // suspended (else binding would flip it back to active — an auth bypass).
      if (invited && !invited.clerkUserId && invited.status === "invited") {
        await db1
          .update(platformStaff)
          .set({ clerkUserId: userId, status: "active" })
          .where(eq(platformStaff.id, invited.id));
        staff = { ...invited, clerkUserId: userId, status: "active" };
      }
    }
  }

  if (!staff || staff.status === "suspended") return null; // fail closed

  return {
    clerkUserId: userId,
    isSuperAdmin: false,
    platformRole: staff.platformRole as PlatformRole,
  };
}
