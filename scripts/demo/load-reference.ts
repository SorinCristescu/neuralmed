// Load reference data into the DEMO database (docs/plans/cabinet-demo.md
// §Step 2). Copies ONLY the non-PHI reference tables the reset keeps
// (src/lib/demo/keep-tables.ts): ICD-10, medicines, lab tests,
// terminology, specialties, platform form templates, voices. Nothing from a
// cabinet, nothing from tier2, ever.
//
//   SOURCE_DATABASE_URL=<production admin, read-only use> \
//   TARGET_DATABASE_URL=<demo admin> \
//     node --import tsx scripts/demo/load-reference.ts [--dry-run]
//
// Refuses when the target looks like production. Re-run monthly, or after
// the medicine/lab syncs.

import postgres from "postgres";

import { DEMO_KEEP_TABLES } from "../../src/lib/demo/keep-tables";

const dryRun = process.argv.includes("--dry-run");
const PROD_REFS = (process.env.PROD_SUPABASE_REFS ?? "tckhftermzbfttpnyxhx").split(",");

// Copy order: parents before children (FKs between reference tables).
const ORDER = [
  "tier1.specialty",
  "tier1.teleconsult_specialties",
  "tier1.competence",
  "tier1.terminology",
  "tier1.terminology_item",
  "tier1.icd10_codes",
  "tier1.lab_tests",
  "tier1.medicines",
  "tier1.medicine_prices",
  "tier1.medicine_reimbursement",
  "tier1.medicine_rcp",
  "tier1.medicine_specialty_hint",
  "tier1.medicine_prescription_stats",
  "tier1.supplements",
  "tier1.med_sync_run",
  "tier1.med_source_snapshot",
  "tier1.med_staging_raw",
  "tier1.med_sync_anomaly",
  "tier1.platform_form_templates",
  "tier1.voices",
  "tier1.document_template",
];

const BATCH = 2000;

async function main() {
  const source = process.env.SOURCE_DATABASE_URL;
  const target = process.env.TARGET_DATABASE_URL;
  if (!source || !target) throw new Error("Set SOURCE_DATABASE_URL and TARGET_DATABASE_URL.");
  if (PROD_REFS.some((r) => r && target.includes(r))) {
    throw new Error("TARGET_DATABASE_URL looks like production. Refusing.");
  }
  for (const t of ORDER) {
    if (!DEMO_KEEP_TABLES.has(t)) throw new Error(`${t} is not a kept reference table`);
  }

  const src = postgres(source, { prepare: false, max: 1, onnotice: () => {} });
  const dst = postgres(target, { prepare: false, max: 1, onnotice: () => {} });
  try {
    await dst.begin(async (tx) => {
      // Empty the target reference tables, children first.
      for (const t of [...ORDER].reverse()) {
        if (t === "tier1.document_template") {
          await tx`delete from tier1.document_template where practice_id is null`;
        } else {
          await tx.unsafe(`TRUNCATE ${t} RESTART IDENTITY CASCADE`);
        }
      }
      for (const t of ORDER) {
        const where = t === "tier1.document_template" ? "where practice_id is null" : "";
        let copied = 0;
        for (let offset = 0; ; offset += BATCH) {
          const rows = await src.unsafe(`select * from ${t} ${where} order by 1 limit ${BATCH} offset ${offset}`);
          if (rows.length === 0) break;
          if (!dryRun) {
            const [schema, table] = t.split(".");
            // Rows come straight from the same table on the source side.
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await tx`insert into ${tx(schema)}.${tx(table)} ${tx(rows as any)}`;
          }
          copied += rows.length;
          if (rows.length < BATCH) break;
        }
        console.log(`${dryRun ? "[dry-run] " : ""}${t}: ${copied}`);
      }
      if (dryRun) throw new Error("dry-run: rolled back");
    });
  } catch (err) {
    if (!(dryRun && err instanceof Error && err.message.startsWith("dry-run"))) throw err;
  } finally {
    await src.end();
    await dst.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
