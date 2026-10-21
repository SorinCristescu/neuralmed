import { sql } from "drizzle-orm";

import { practices } from "@/lib/db/tier1/schema";

// Real cabinets vs test fixtures. The isolation tests run against the same
// database and create thousands of practices with made-up Clerk ids
// ("org_agent_…", "org_test_…"); a real cabinet is backed by an id Clerk
// issued: "org_" + 27 alphanumerics. The rows stay; the platform's lists
// show the real ones only.
const CLERK_ORG_ID = "^org_[A-Za-z0-9]{27}$";
const CLERK_ORG_ID_RE = new RegExp(CLERK_ORG_ID);

export function isRealClerkOrgId(clerkOrgId: string | null | undefined): boolean {
  return !!clerkOrgId && CLERK_ORG_ID_RE.test(clerkOrgId);
}

// The same rule as a WHERE condition on tier1.practices…
export const realPracticeSql = sql`${practices.clerkOrgId} ~ ${CLERK_ORG_ID}`;

// …and as the set of real practice ids, for tables that only hold practice_id.
export const realPracticeIdsSql = sql`(select id from tier1.practices where clerk_org_id ~ ${CLERK_ORG_ID})`;
