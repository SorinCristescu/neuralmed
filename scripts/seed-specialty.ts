// Specialty and competence catalogue seed (W1, migration 0059).
//
//   node --env-file=.env.local --import tsx scripts/seed-specialty.ts
//   node --env-file=.env.local --import tsx scripts/seed-specialty.ts --check
//
// Idempotent: upserts on `code`. Data lives in db/seeds/specialty-ro.ts.
//
// ⚠️ VERIFY BEFORE GO-LIVE. The list reflects the established structure, not a
// legally certified extract, and is amended by ministerial order (spec :1042).
// `cnas_code` is deliberately left NULL — a guessed CNAS code is a rejected
// report, not a cosmetic defect.
//
// Parents are inserted before children so the self-referencing FK holds
// without deferring the constraint.

import { sql } from "drizzle-orm";

import { db1 } from "../src/lib/db/tier1/client";
import {
  COMPETENCE_SEED,
  SPECIALTY_SEED,
  type SeedSpecialty,
} from "../db/seeds/specialty-ro";

const CHECK_ONLY = process.argv.includes("--check");

/** Parents first — the self-FK is immediate, not deferred. */
function inDependencyOrder(items: SeedSpecialty[]): SeedSpecialty[] {
  const byCode = new Map(items.map((s) => [s.code, s]));
  const done = new Set<string>();
  const out: SeedSpecialty[] = [];
  const visit = (s: SeedSpecialty, seen: Set<string>) => {
    if (done.has(s.code)) return;
    if (seen.has(s.code)) throw new Error(`specialty parent cycle at "${s.code}"`);
    seen.add(s.code);
    if (s.parentCode) {
      const parent = byCode.get(s.parentCode);
      if (!parent) throw new Error(`"${s.code}" has unknown parentCode "${s.parentCode}"`);
      visit(parent, seen);
    }
    done.add(s.code);
    out.push(s);
  };
  for (const s of items) visit(s, new Set());
  return out;
}

async function main() {
  const dupes = SPECIALTY_SEED.map((s) => s.code).filter(
    (c, i, a) => a.indexOf(c) !== i,
  );
  if (dupes.length) throw new Error(`duplicate specialty codes: ${dupes.join(", ")}`);

  const ordered = inDependencyOrder(SPECIALTY_SEED);

  const unknownApplies = COMPETENCE_SEED.flatMap((c) =>
    c.appliesTo
      .filter((code) => !SPECIALTY_SEED.some((s) => s.code === code))
      .map((code) => `${c.code} -> ${code}`),
  );
  if (unknownApplies.length) {
    throw new Error(`competence appliesTo references unknown specialties: ${unknownApplies.join(", ")}`);
  }

  console.log(
    `validated ${ordered.length} specialties (${new Set(ordered.map((s) => s.category)).size} categories, ` +
      `${ordered.filter((s) => s.parentCode).length} subspecialties) and ${COMPETENCE_SEED.length} competences`,
  );
  if (CHECK_ONLY) {
    console.log("--check: nothing written");
    return;
  }

  for (const s of ordered) {
    await db1.execute(sql`
      INSERT INTO tier1.specialty
        (code, name_ro, name_en, category, parent_code, is_pediatric, active)
      VALUES (${s.code}, ${s.nameRo}, ${s.nameEn ?? null}, ${s.category},
              ${s.parentCode ?? null}, ${s.isPediatric ?? false}, true)
      ON CONFLICT (code) DO UPDATE SET
        name_ro = EXCLUDED.name_ro,
        name_en = EXCLUDED.name_en,
        category = EXCLUDED.category,
        parent_code = EXCLUDED.parent_code,
        is_pediatric = EXCLUDED.is_pediatric
    `);
  }

  for (const c of COMPETENCE_SEED) {
    await db1.execute(sql`
      INSERT INTO tier1.competence (code, name_ro, applies_to, active)
      VALUES (${c.code}, ${c.nameRo},
              ${sql`ARRAY[${sql.join(c.appliesTo.map((a) => sql`${a}`), sql`, `)}]::text[]`},
              true)
      ON CONFLICT (code) DO UPDATE SET
        name_ro = EXCLUDED.name_ro,
        applies_to = EXCLUDED.applies_to
    `);
  }

  const byCat = (await db1.execute(sql`
    SELECT category, count(*)::int AS n FROM tier1.specialty GROUP BY 1 ORDER BY 1
  `)) as unknown as { category: string; n: number }[];
  const [comp] = (await db1.execute(sql`
    SELECT count(*)::int AS n FROM tier1.competence
  `)) as unknown as { n: number }[];

  console.log("\nseeded specialties:");
  for (const c of byCat) console.log(`  ${c.category.padEnd(14)} ${c.n}`);
  console.log(`  ${"competences".padEnd(14)} ${comp.n}`);
  console.log(
    "\n⚠️  cnas_code is NULL for every row (open input I-3) and the list needs" +
      "\n    Ministry of Health verification before go-live (open input I-4).",
  );
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("seed failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
