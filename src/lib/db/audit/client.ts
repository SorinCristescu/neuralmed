import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

// Audit client. Connects as `audit_writer` — INSERT-only on the audit
// schema. No SELECT grant, so `INSERT … RETURNING` fails at the database:
// the write-through layer (TASK-010) must not use `.returning()`.
// Transaction-mode pooler (port 6543): prepared statements must stay off.
const connectionString = process.env.DATABASE_URL_AUDIT;
if (!connectionString) {
  throw new Error("DATABASE_URL_AUDIT is not set");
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
  __nm_audit?: ReturnType<typeof postgres>;
};

const client =
  globalForDb.__nm_audit ?? postgres(connectionString, { prepare: false });

if (process.env.NODE_ENV !== "production") globalForDb.__nm_audit = client;


export const dbAudit = drizzle(client);
