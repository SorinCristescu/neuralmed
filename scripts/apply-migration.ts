import { readFileSync } from "node:fs";

import postgres from "postgres";

// Applies one hand-written migration as the admin role, for machines without
// psql installed (db/README.md documents the psql route as the primary one).
// The file is sent as a single multi-statement batch, exactly like `psql -f`.
//
// Run: node --env-file=.env.local --import tsx scripts/apply-migration.ts db/migrations/0053_x.sql
async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: apply-migration.ts <path-to-sql>");

  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set");

  const client = postgres(url, { prepare: false, max: 1 });
  try {
    await client.unsafe(readFileSync(file, "utf8"));
    console.log(`applied ${file}`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
