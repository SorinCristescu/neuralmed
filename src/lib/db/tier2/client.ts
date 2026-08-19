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

// ⚠️ HMR-SAFE SINGLETON. Next's dev server re-evaluates a module every time
// anything in its import graph changes, and a bare `postgres(...)` at module
// scope therefore creates a NEW pool on every recompile while the old one keeps
// its sockets open — postgres.js defaults to max 10 per pool, so a long editing
// session leaks them in tens until the Supavisor pooler refuses new clients
// with `(EMAXCONN) max client connections reached`. The database itself stays
// almost idle, which is what makes it confusing to diagnose: the exhaustion is
// at the POOLER, not at Postgres.
//
// Caching on globalThis survives module reload, so dev keeps exactly one pool.
// Dev-only: production has no HMR, and a module-scope client there is correct.
const globalForDb = globalThis as unknown as {
  __nm_tier2?: ReturnType<typeof postgres>;
};

const client =
  globalForDb.__nm_tier2 ?? postgres(connectionString, { prepare: false });

if (process.env.NODE_ENV !== "production") globalForDb.__nm_tier2 = client;


export const db2 = drizzle(client);
