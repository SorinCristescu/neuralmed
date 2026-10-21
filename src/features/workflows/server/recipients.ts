import "server-only";

import { clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { platformStaff } from "@/lib/db/tier1/schema";

// Who an "internal" workflow e-mail may go to (step 7): active platform staff
// plus the super-admins (whose addresses live in Clerk, not in the DB).
// External recipients arrive with the outreach rules of step 16.
export async function internalRecipients(): Promise<string[]> {
  const staff = await db1
    .select({ email: platformStaff.email })
    .from(platformStaff)
    .where(eq(platformStaff.status, "active"));
  const ids = (process.env.SUPERADMIN_CLERK_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const admins: string[] = [];
  if (ids.length) {
    const clerk = await clerkClient();
    const { data } = await clerk.users.getUserList({ userId: ids, limit: ids.length });
    for (const u of data) for (const e of u.emailAddresses) admins.push(e.emailAddress);
  }
  return [...new Set([...staff.map((s) => s.email), ...admins].map((e) => e.toLowerCase()))];
}
