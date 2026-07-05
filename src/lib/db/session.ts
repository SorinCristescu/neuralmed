import { sql } from "drizzle-orm";

import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";
import { db2 } from "@/lib/db/tier2/client";

// THE tier2 access path (TASK-009). Every tier2 read/write goes through
// withPracticeContext: a transaction whose first statement sets the RLS
// session variables (set_config(..., true) == SET LOCAL — transaction-
// scoped, parameterizable, safe on the transaction pooler because Supavisor
// pins the connection for the transaction's duration). RLS policies on
// tier2 tables key off app.practice_id / app.member_id / app.member_role.

type Tier2Db = Pick<typeof db2, "transaction">;
export type Tier2Tx = Parameters<Parameters<typeof db2.transaction>[0]>[0];

// Context-explicit primitive — used by tests, scripts, and webhook/Inngest
// code paths that resolve context without a Clerk request.
export async function runWithPracticeContext<T>(
  ctx: PracticeContext,
  fn: (tx: Tier2Tx) => Promise<T>,
  db: Tier2Db = db2,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT set_config('app.practice_id', ${ctx.practiceId}, true),
             set_config('app.member_id', ${ctx.memberId}, true),
             set_config('app.member_role', ${ctx.memberRole}, true)
    `);
    return fn(tx);
  });
}

// Request-path entry point: Clerk auth() -> member row -> scoped transaction.
export async function withPracticeContext<T>(
  fn: (tx: Tier2Tx) => Promise<T>,
): Promise<T> {
  const ctx = await getPracticeContext();
  return runWithPracticeContext(ctx, fn);
}
