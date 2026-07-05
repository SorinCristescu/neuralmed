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

const client = postgres(connectionString, { prepare: false });

export const db1 = drizzle(client, { schema });
