import { sql } from "drizzle-orm";

import { dbAudit } from "../src/lib/db/audit/client";
import { db1 } from "../src/lib/db/tier1/client";
import { db2 } from "../src/lib/db/tier2/client";

// Smoke-tests the three isolated clients against the live database:
// each worker must reach its own schema and be DENIED on the others.
// Run: npx tsx --env-file=.env.local scripts/db-smoke.ts
async function expectOk(name: string, fn: () => Promise<unknown>) {
  await fn();
  console.log(`OK    ${name}`);
}

async function expectDenied(name: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    console.error(`FAIL  ${name} — expected permission denied, got success`);
    process.exitCode = 1;
  } catch (err) {
    // Drizzle wraps the Postgres error; walk the cause chain for the real one.
    let message = "";
    for (let e: unknown = err; e instanceof Error; e = e.cause) {
      message += ` ${e.message}`;
    }
    if (/permission denied/i.test(message)) {
      console.log(`OK    ${name} (denied as expected)`);
    } else {
      console.error(`FAIL  ${name} — unexpected error: ${message}`);
      process.exitCode = 1;
    }
  }
}

async function main() {
  await expectOk("tier1 client: current_user + own schema visible", () =>
    db1.execute(sql`select current_user`),
  );
  await expectOk("tier2 client: current_user", () =>
    db2.execute(sql`select current_user`),
  );
  await expectOk("audit client: current_user", () =>
    dbAudit.execute(sql`select current_user`),
  );

  // Schema-permission check fires before table lookup, so referencing any
  // relation in a forbidden schema yields "permission denied for schema …".
  await expectDenied("tier1 client reading tier2", () =>
    db1.execute(sql`select * from tier2.smoke_probe`),
  );
  await expectDenied("tier2 client reading tier1", () =>
    db2.execute(sql`select * from tier1.smoke_probe`),
  );
  await expectDenied("audit client reading tier1", () =>
    dbAudit.execute(sql`select * from tier1.smoke_probe`),
  );

  process.exit(process.exitCode ?? 0);
}

main().catch((err) => {
  console.error("FAIL  smoke script crashed:", err);
  process.exit(1);
});
