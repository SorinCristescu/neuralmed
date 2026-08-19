import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

// Tier-1 (operational, non-PHI) client. Connects as the `tier1_worker`
// Postgres role, which holds GRANTs on the tier1 schema ONLY — a query that
// touches tier2 fails in the database, not in application code.
// Transaction-mode pooler (port 6543): prepared statements must stay off.
const connectionString = process.env.DATABASE_URL_TIER1;
if (!connectionString) {
  throw new Error("DATABASE_URL_TIER1 is not set");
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
  __nm_tier1?: ReturnType<typeof postgres>;
};

const client =
  globalForDb.__nm_tier1 ?? postgres(connectionString, { prepare: false });

if (process.env.NODE_ENV !== "production") globalForDb.__nm_tier1 = client;


export const db1 = drizzle(client, { schema });
