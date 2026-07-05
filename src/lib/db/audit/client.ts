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

const client = postgres(connectionString, { prepare: false });

export const dbAudit = drizzle(client);
