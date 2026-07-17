import { readFileSync } from "node:fs";

import { runMedicinesSync } from "@/features/medicines/sync/engine";

// One-off ANMDMR nomenclator import from a locally downloaded file.
// Reuses the real sync engine (parse → fingerprint → diff → apply → SCD2) so
// this validates the same code path the weekly cron uses. Differences for a
// local bootstrap: read bytes from disk instead of fetching; skip the
// raw-snapshot storage upload (no bucket needed); `force` to apply the whole
// file without change-classification (the DB starts empty).
//
// Run: node --env-file=.env.local --import tsx scripts/import-anmdmr.ts [path]

const FILE = process.argv[2] ?? "docs/nomenclator_medicamente.xlsx";

async function main() {
  const bytes = new Uint8Array(readFileSync(FILE));
  console.log(`Importing ANMDMR nomenclator from ${FILE} (${bytes.byteLength} bytes)…`);

  const result = await runMedicinesSync("anmdmr", {
    getBytes: async () => ({ bytes, sourceUrl: `file://${FILE}` }),
    uploadRaw: async () => null,
    force: true,
  });

  console.log("Result:", JSON.stringify(result, null, 2));
  if (result.outcome !== "applied") {
    console.error(
      `\n✗ Not applied (outcome: ${result.outcome}). Anomalies: ${result.anomalies?.join(", ") || "none"}`,
    );
    process.exit(1);
  }
  console.log(
    `\n✓ Applied — rows_in=${result.counts?.rowsIn} added=${result.counts?.added} changed=${result.counts?.changed} removed=${result.counts?.removed}`,
  );
  process.exit(0);
}

main().catch((e) => {
  console.error("Import failed:", e);
  process.exit(1);
});
