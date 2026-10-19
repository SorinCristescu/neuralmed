import "server-only";

import postgres from "postgres";

import { assertDemoDatabase, isDemo } from "@/lib/demo/mode";

// Nightly demo reset (docs/plans/cabinet-demo.md §Step 5.3). Demo database
// ONLY: wipes every practice-scoped table, keeps the reference data, and
// returns the cabinets used recently so the caller can rebuild them.
//
// TRUNCATE is used on purpose: it does not fire the row triggers that make
// notes, prescriptions and signatures immutable (forbid_record_mutation), so
// the demo can be reset although the same data could never be deleted row by
// row. Without CASCADE: if a kept reference table ever pointed at a wiped
// table, the reset fails loudly instead of silently wiping reference data.

/** Reference tables that survive the reset (loaded from production, non-PHI). */
export const DEMO_KEEP_TABLES = new Set([
  "tier1.icd10_codes",
  "tier1.lab_tests",
  "tier1.medicines",
  "tier1.medicine_prices",
  "tier1.medicine_reimbursement",
  "tier1.medicine_rcp",
  "tier1.medicine_specialty_hint",
  "tier1.medicine_prescription_stats",
  "tier1.med_source_snapshot",
  "tier1.med_staging_raw",
  "tier1.med_sync_anomaly",
  "tier1.med_sync_run",
  "tier1.supplements",
  "tier1.platform_form_templates",
  "tier1.specialty",
  "tier1.competence",
  "tier1.terminology",
  "tier1.terminology_item",
  "tier1.voices",
  // Holds both system rows (practice_id NULL, kept) and cabinet rows
  // (deleted separately below).
  "tier1.document_template",
]);

export type ResetReport = {
  truncated: string[];
  recentOwners: { key: string; label: string }[];
};

/** Wipe the demo database's practice data. Refuses outside the demo. */
export async function resetDemoDatabase(): Promise<ResetReport> {
  if (!isDemo()) throw new Error("[demo-reset] refused: not the demo deployment");
  assertDemoDatabase();
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) throw new Error("[demo-reset] DATABASE_URL_ADMIN is not set");

  const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  try {
    return await sql.begin(async (tx) => {
      // Cabinets used in the last 7 days get rebuilt right after the reset.
      const recent = await tx<{ demo_owner: string; name: string }[]>`
        select demo_owner, name from tier1.practices
         where demo_owner is not null and demo_owner not like 'retired:%'
           and demo_seeded_at > now() - interval '7 days'
      `;
      const tables = await tx<{ t: string }[]>`
        select table_schema || '.' || table_name as t
          from information_schema.tables
         where table_schema in ('tier1','tier2','audit') and table_type = 'BASE TABLE'
         order by 1
      `;
      const wipe = tables.map((r) => r.t).filter((t) => !DEMO_KEEP_TABLES.has(t));
      await tx`delete from tier1.document_template where practice_id is not null`;
      // tier1.practices is referenced by a KEPT table (document_template's
      // system rows), and Postgres refuses to TRUNCATE a referenced table. So
      // everything else is truncated, then the practice rows are deleted
      // (nothing references them any more by then).
      const truncate = wipe.filter((t) => t !== "tier1.practices");
      if (truncate.length > 0) {
        const list = truncate.map((t) => t.split(".").map((p) => `"${p}"`).join(".")).join(", ");
        await tx.unsafe(`TRUNCATE ${list} RESTART IDENTITY`);
      }
      await tx`delete from tier1.practices`;
      return {
        truncated: wipe,
        recentOwners: recent.map((r) => ({ key: r.demo_owner, label: r.name })),
      };
    });
  } finally {
    await sql.end();
  }
}
