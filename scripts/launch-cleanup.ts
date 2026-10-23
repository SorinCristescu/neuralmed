import postgres from "postgres";

import { cleanupReport, runLaunchCleanup } from "../src/features/patients/server/launch-cleanup-run";
import { productionWriteRefusal } from "../src/lib/db/production-guard";

// Curățarea la lansare (#16, spec #1 D17): brings the patients written before
// the new rules up to them, once. Phones to E.164, the missing Pacient–Cabinet
// links, the CNPs checked, Posibil duplicat flagged. Nothing is merged.
//
// Order: demo (dry run, then --apply), then production (dry run, the report to
// the user, then --apply with the confirmation, only with their go).
//
// Usage (DATABASE_URL_ADMIN picks the database):
//   node --env-file=.env.demo --import tsx scripts/launch-cleanup.ts                  # dry run: report only
//   node --env-file=.env.demo --import tsx scripts/launch-cleanup.ts --apply          # write, one transaction
//   … --apply --confirma-productia=tckhftermzbfttpnyxhx                               # production only
//   … --cabinet=<practice id>                                                         # one cabinet only
// A second run changes nothing.

const argv = process.argv.slice(2);
const apply = argv.includes("--apply");
const cabinets = argv.filter((a) => a.startsWith("--cabinet=")).map((a) => a.slice("--cabinet=".length));

const refusal = productionWriteRefusal("curățarea la lansare", argv);
if (refusal) {
  console.error(refusal);
  process.exit(1);
}

const url = process.env.DATABASE_URL_ADMIN;
if (!url) {
  console.error("DATABASE_URL_ADMIN lipsește.");
  process.exit(1);
}
const sql = postgres(url, { ssl: "require", max: 1, idle_timeout: 10, prepare: false, onnotice: () => {} });

async function main() {
  try {
    const plan = await runLaunchCleanup(sql, { apply, scope: cabinets.length ? { practiceIds: cabinets } : null });
    console.log(cleanupReport(plan, { apply }));
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
