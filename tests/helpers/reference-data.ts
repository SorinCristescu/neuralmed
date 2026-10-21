// Isolation-suite global setup: the platform reference data every real
// database is loaded with by scripts, not migrations — the specialty and
// competence catalogue (scripts/seed-specialty.ts), the ICD-10 nomenclature
// (scripts/import-icd10.mjs) and the controlled terminology
// (scripts/seed-terminology.ts). CI runs against a hermetic postgres that
// only has the migrations, so without this every test that searches ICD-10,
// binds a specialty or reads a terminology entry fails for want of data.
//
// Insert-only and per table only when the table is empty: a local run against
// a populated database (.env.local) changes nothing.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import postgres from "postgres";

import { COMPETENCE_SEED, SPECIALTY_SEED, type SeedSpecialty } from "../../db/seeds/specialty-ro";
import { SEED_SOURCE, TERMINOLOGY_SEED } from "../../db/seeds/terminology-ro";

function tier1Url(): string | undefined {
  if (process.env.DATABASE_URL_TIER1) return process.env.DATABASE_URL_TIER1;
  const path = fileURLToPath(new URL("../../.env.local", import.meta.url));
  if (!existsSync(path)) return undefined;
  const line = readFileSync(path, "utf8")
    .split("\n")
    .find((l) => l.startsWith("DATABASE_URL_TIER1="));
  return line?.slice("DATABASE_URL_TIER1=".length).trim().replace(/^"|"$/g, "");
}

/** Parents first: tier1.specialty.parent_code is an immediate self-FK. */
function parentsFirst(items: SeedSpecialty[]): SeedSpecialty[] {
  const byCode = new Map(items.map((s) => [s.code, s]));
  const out: SeedSpecialty[] = [];
  const done = new Set<string>();
  const visit = (s: SeedSpecialty) => {
    if (done.has(s.code)) return;
    if (s.parentCode) visit(byCode.get(s.parentCode)!);
    done.add(s.code);
    out.push(s);
  };
  items.forEach(visit);
  return out;
}

export default async function setup() {
  const url = tier1Url();
  if (!url) return;
  const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  const loaded: string[] = [];
  const empty = async (table: string) =>
    (await sql.unsafe(`SELECT NOT EXISTS (SELECT 1 FROM ${table}) AS empty`))[0].empty as boolean;
  try {
    if (await empty("tier1.specialty")) {
      loaded.push("tier1.specialty");
      for (const s of parentsFirst(SPECIALTY_SEED)) {
        await sql`
          INSERT INTO tier1.specialty (code, name_ro, name_en, category, parent_code, is_pediatric, active)
          VALUES (${s.code}, ${s.nameRo}, ${s.nameEn ?? null}, ${s.category},
                  ${s.parentCode ?? null}, ${s.isPediatric ?? false}, true)
          ON CONFLICT (code) DO NOTHING`;
      }
    }
    if (await empty("tier1.competence")) {
      loaded.push("tier1.competence");
      for (const c of COMPETENCE_SEED) {
        await sql`
          INSERT INTO tier1.competence (code, name_ro, applies_to, active)
          VALUES (${c.code}, ${c.nameRo}, ${c.appliesTo}, true)
          ON CONFLICT (code) DO NOTHING`;
      }
    }
    if (await empty("tier1.icd10_codes")) {
      loaded.push("tier1.icd10_codes");
      const csv = fileURLToPath(new URL("../../db/seeds/icd10-ro-full.csv", import.meta.url));
      const rows = readFileSync(csv, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.includes(";"))
        .map((l) => {
          const i = l.indexOf(";");
          return { code: l.slice(0, i).trim(), label_ro: l.slice(i + 1).trim() };
        })
        .filter((r) => r.code && r.label_ro);
      for (let i = 0; i < rows.length; i += 1000) {
        await sql`INSERT INTO tier1.icd10_codes ${sql(rows.slice(i, i + 1000))} ON CONFLICT (code) DO NOTHING`;
      }
    }
    if (await empty("tier1.terminology_item")) {
      loaded.push("tier1.terminology_item");
      for (const [list, items] of Object.entries(TERMINOLOGY_SEED)) {
        for (const i of items) {
          await sql`
            INSERT INTO tier1.terminology_item
              (terminology_code, code, label_patient, label_clinical, synonyms,
               icd10_code, atc_code, category, patient_selectable, source)
            VALUES (${list}, ${i.code}, ${i.labelPatient}, ${i.labelClinical}, ${i.synonyms ?? []},
                    ${i.icd10Code ?? null}, ${i.atcCode ?? null}, ${i.category ?? null},
                    ${i.patientSelectable ?? true}, ${SEED_SOURCE})
            ON CONFLICT (terminology_code, code) DO NOTHING`;
        }
      }
    }
  } finally {
    await sql.end();
  }
  // Fresh bulk loads have no planner statistics (a real database gets them
  // from autovacuum); ANALYZE needs the table owner, so the admin connection.
  const admin = process.env.DATABASE_URL_ADMIN;
  if (loaded.length && admin) {
    const a = postgres(admin, { prepare: false, max: 1, onnotice: () => {} });
    try {
      for (const t of loaded) await a.unsafe(`ANALYZE ${t}`);
    } finally {
      await a.end();
    }
  }
}
