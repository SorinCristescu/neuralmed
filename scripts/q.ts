import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ad-hoc read-only SQL console for manual testing (docs/testing/*.md), because
// this machine has no psql and tier2 is unreadable without a practice context.
//
//   npm run q -- "select count(*) from tier1.appointments"
//   npm run q -- --t2 "select status, count(*) from tier2.visits group by 1"
//
// --t2 runs inside Cabinet Dr. House / founder context, so what you see is
// exactly what RLS shows that physician — the point of the check, not a
// limitation. Writes are refused: this is for verifying, not fixing.

const PRACTICE_NAME = "Cabinet Dr. House";
const FOUNDER_CLERK_ID = "user_3G6JjrZIGdrF0md9Gmc1vaQzdSJ";

async function main() {
  const args = process.argv.slice(2);
  const t2 = args[0] === "--t2";
  const query = (t2 ? args.slice(1) : args).join(" ").trim();
  if (!query) {
    console.error('usage: npm run q -- [--t2] "select …"');
    process.exit(1);
  }
  if (!/^(select|with|explain|show)\b/i.test(query)) {
    console.error("BLOCKED: read-only console — start with select/with/explain/show.");
    process.exit(1);
  }

  if (!t2) {
    console.table(await db1.execute(sql.raw(query)));
    process.exit(0);
  }

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.name, PRACTICE_NAME),
  });
  const founder = practice
    ? await db1.query.members.findFirst({
        where: and(
          eq(members.practiceId, practice.id),
          eq(members.clerkUserId, FOUNDER_CLERK_ID),
        ),
      })
    : undefined;
  if (!practice || !founder) {
    console.error(`BLOCKED: ${PRACTICE_NAME} / founder member not found.`);
    process.exit(1);
  }
  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: founder.id,
    isAdmin: true,
    clinicalRole: "physician",
    clerkUserId: FOUNDER_CLERK_ID,
  };
  await runWithPracticeContext(ctx, async (tx) => {
    console.table(await tx.execute(sql.raw(query)));
  });
  process.exit(0);
}

main();
