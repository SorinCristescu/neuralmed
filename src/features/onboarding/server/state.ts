import "server-only";

import { eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// The practice's onboarding state (resume point), or null when the row is
// missing. Read by the practice shell's onboarding gate on every render.
export async function practiceOnboardingState(practiceId: string): Promise<string | null> {
  const [row] = await db1
    .select({ state: practices.onboardingState })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  return row?.state ?? null;
}
