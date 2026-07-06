// ICD-10 RO nomenclature import (TASK-028).
//
//   node scripts/import-icd10.mjs <path-to-csv>
//
// CSV format: `code;label_ro` per line (UTF-8, no header required; lines
// without a semicolon are skipped). Idempotent upsert — rerun freely.
//
// OFFICIAL SOURCES (PDF — convert/export to the CSV format above):
//   - Lista tabelară a bolilor ICD-10-AM (INMSS/DRG):
//     https://drg.inmss.ro/DocDRG/ListaTabelara_Boli_ICD_10_AM.pdf
//   - "Lista 999" (ambulatory reporting subset, CNAS/SIUI)
// The repo ships db/seeds/icd10-starter.csv (cardiology-focused subset) so
// development and the pilot's core codes work out of the box; import the
// full official list before go-live.
import { readFileSync } from "node:fs";
import postgres from "postgres";

const csvPath = process.argv[2] ?? "db/seeds/icd10-starter.csv";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [
      l.slice(0, l.indexOf("=")).trim(),
      l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, ""),
    ]),
);

const url = process.env.DATABASE_URL_TIER1 ?? env.DATABASE_URL_TIER1;
if (!url) throw new Error("DATABASE_URL_TIER1 not set");
const sql = postgres(url, { prepare: false });

const rows = readFileSync(csvPath, "utf8")
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line.includes(";"))
  .map((line) => {
    const i = line.indexOf(";");
    return { code: line.slice(0, i).trim(), label: line.slice(i + 1).trim() };
  })
  .filter((r) => r.code && r.label);

let imported = 0;
for (const batch of Array.from(
  { length: Math.ceil(rows.length / 500) },
  (_, i) => rows.slice(i * 500, (i + 1) * 500),
)) {
  await sql`
    INSERT INTO tier1.icd10_codes ${sql(
      batch.map((r) => ({ code: r.code, label_ro: r.label })),
    )}
    ON CONFLICT (code) DO UPDATE SET label_ro = EXCLUDED.label_ro`;
  imported += batch.length;
}

const [{ count }] = await sql`SELECT count(*)::int AS count FROM tier1.icd10_codes`;
console.log(`imported/updated ${imported} rows from ${csvPath}; table now holds ${count}`);
await sql.end();
