// Platform controlled-terminology seed (W1, migration 0059).
//
//   node --env-file=.env.local --import tsx scripts/seed-terminology.ts
//   node --env-file=.env.local --import tsx scripts/seed-terminology.ts --check
//
// Idempotent: upserts on (terminology_code, code), so rerun freely. `--check`
// validates and reports without writing.
//
// Data lives in db/seeds/terminology-ro.ts, deliberately separate so a
// clinician can review the entries without reading the loader.
//
// ⚠️ Every icd10Code / atcCode is a BINDING, never identity. The clinical row
// references terminology_item.code. This script VALIDATES the bindings resolve
// (ICD-10 against tier1.icd10_codes, ATC against tier1.medicines) and refuses
// to seed a dangling one — a binding that points nowhere is how a "coded"
// record quietly becomes free text again.

import { sql } from "drizzle-orm";

import { db1 } from "../src/lib/db/tier1/client";
import { SEED_SOURCE, TERMINOLOGY_SEED, type SeedItem } from "../db/seeds/terminology-ro";

const CHECK_ONLY = process.argv.includes("--check");

async function resolvableIcd10(codes: string[]): Promise<Set<string>> {
  if (codes.length === 0) return new Set();
  const rows = (await db1.execute(sql`
    SELECT code FROM tier1.icd10_codes
    WHERE code IN (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})
  `)) as unknown as { code: string }[];
  return new Set(rows.map((r) => r.code));
}

async function resolvableAtc(prefixes: string[]): Promise<Set<string>> {
  const ok = new Set<string>();
  for (const p of prefixes) {
    const rows = (await db1.execute(sql`
      SELECT 1 AS hit FROM tier1.medicines WHERE atc_code LIKE ${p + "%"} LIMIT 1
    `)) as unknown as { hit: number }[];
    if (rows.length > 0) ok.add(p);
  }
  return ok;
}

async function main() {
  const lists = Object.entries(TERMINOLOGY_SEED);

  // A list row must exist (migration 0059 seeds all seven) before its items.
  const known = new Set(
    (
      (await db1.execute(sql`SELECT code FROM tier1.terminology`)) as unknown as {
        code: string;
      }[]
    ).map((r) => r.code),
  );
  for (const [listCode] of lists) {
    if (!known.has(listCode)) {
      throw new Error(
        `terminology list "${listCode}" is missing — apply db/migrations/0059_terminology_and_specialty.sql first`,
      );
    }
  }

  const allIcd10 = [...new Set(lists.flatMap(([, items]) => items.map((i) => i.icd10Code).filter(Boolean) as string[]))];
  const allAtc = [...new Set(lists.flatMap(([, items]) => items.map((i) => i.atcCode).filter(Boolean) as string[]))];
  const icd10Ok = await resolvableIcd10(allIcd10);
  const atcOk = await resolvableAtc(allAtc);

  const dangling: string[] = [];
  const dupes: string[] = [];
  const seen = new Set<string>();
  for (const [listCode, items] of lists) {
    for (const item of items) {
      const key = `${listCode}/${item.code}`;
      if (seen.has(key)) dupes.push(key);
      seen.add(key);
      if (item.icd10Code && !icd10Ok.has(item.icd10Code)) {
        dangling.push(`${key}: icd10 "${item.icd10Code}" not in tier1.icd10_codes`);
      }
      if (item.atcCode && !atcOk.has(item.atcCode)) {
        dangling.push(`${key}: atc "${item.atcCode}" matches no medicine`);
      }
    }
  }

  if (dupes.length) throw new Error(`duplicate codes: ${dupes.join(", ")}`);
  if (dangling.length) {
    console.error(`\n${dangling.length} dangling binding(s) — refusing to seed:`);
    for (const d of dangling) console.error(`  ${d}`);
    process.exit(1);
  }

  const total = lists.reduce((n, [, items]) => n + items.length, 0);
  console.log(
    `validated ${total} entries across ${lists.length} lists: ` +
      `${allIcd10.length} ICD-10 bindings resolve, ${allAtc.length} ATC bindings resolve`,
  );
  if (CHECK_ONLY) {
    console.log("--check: nothing written");
    return;
  }

  for (const [listCode, items] of lists) {
    for (const item of chunk(items, 100)) await upsert(listCode, item);
    console.log(`  ${listCode.padEnd(18)} ${String(items.length).padStart(3)} entries`);
  }

  const counts = (await db1.execute(sql`
    SELECT terminology_code, count(*)::int AS n
    FROM tier1.terminology_item WHERE source = ${SEED_SOURCE}
    GROUP BY 1 ORDER BY 1
  `)) as unknown as { terminology_code: string; n: number }[];
  console.log(`\nseeded (source='${SEED_SOURCE}'):`);
  for (const c of counts) console.log(`  ${c.terminology_code.padEnd(18)} ${c.n}`);
}

function chunk<T>(xs: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(xs.length / size) }, (_, i) =>
    xs.slice(i * size, (i + 1) * size),
  );
}

async function upsert(listCode: string, items: SeedItem[]) {
  for (const i of items) {
    await db1.execute(sql`
      INSERT INTO tier1.terminology_item
        (terminology_code, code, label_patient, label_clinical, synonyms,
         icd10_code, atc_code, category, patient_selectable, source)
      VALUES (
        ${listCode}, ${i.code}, ${i.labelPatient}, ${i.labelClinical},
        ${sql`ARRAY[${sql.join((i.synonyms ?? []).map((s) => sql`${s}`), sql`, `)}]::text[]`},
        ${i.icd10Code ?? null}, ${i.atcCode ?? null}, ${i.category ?? null},
        ${i.patientSelectable ?? true}, ${SEED_SOURCE}
      )
      ON CONFLICT (terminology_code, code) DO UPDATE SET
        label_patient = EXCLUDED.label_patient,
        label_clinical = EXCLUDED.label_clinical,
        synonyms = EXCLUDED.synonyms,
        icd10_code = EXCLUDED.icd10_code,
        atc_code = EXCLUDED.atc_code,
        category = EXCLUDED.category,
        patient_selectable = EXCLUDED.patient_selectable,
        source = EXCLUDED.source
    `);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("seed failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
