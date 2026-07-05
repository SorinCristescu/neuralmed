import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

// Tier-2 (PHI) client — ACCESS-CONTROLLED MODULE.
//
// Only files listed in TIER2_ALLOWLIST.md may import this client; the
// `neuralmed/tier2-import-boundary` ESLint rule blocks everything else.
// Connects as `tier2_worker` (GRANTs on the tier2 schema only). Every tier2
// table carries RLS scoped by `SET LOCAL app.practice_id / app.member_id /
// app.member_role` — all access goes through the session context helper
// (TASK-009), never through this client directly from feature code.
// Transaction-mode pooler (port 6543): prepared statements must stay off.
const connectionString = process.env.DATABASE_URL_TIER2;
if (!connectionString) {
  throw new Error("DATABASE_URL_TIER2 is not set");
}

const client = postgres(connectionString, { prepare: false });

export const db2 = drizzle(client);
