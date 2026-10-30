// Specialty-hint seed from an ATC heuristic (brief §7.4).
//
//   node scripts/seed-specialty-hints.mjs
//
// Seeds tier1.medicine_specialty_hint from each medicine's ATC code, mapping
// ATC anatomical groups (level 1) to specialties. derived_from='atc_heuristic'.
//
// ⚠️ THIS IS EDITORIAL OPINION, NOT DATA (§7.3). ATC is an anatomical group,
// not a specialty: one medicine serves several specialties, one specialty
// spans many ATC groups. The hint is a RANKING WEIGHT surfaced as a
// suggestion — NEVER a filter, never displayed as "this medicine is for X"
// (§2.10). Idempotent upsert — rerun freely.
import { readFileSync } from "node:fs";
import postgres from "postgres";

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

// ATC level-1 anatomical group → candidate specialties (weights ≤ 1). A group
// maps to SEVERAL specialties on purpose — the ranking is many-to-many.
const ATC1 = {
  A: [["gastroenterologie", 0.6], ["diabet", 0.5]],
  B: [["hematologie", 0.7], ["nefrologie", 0.4]],
  C: [["cardiologie", 0.8], ["nefrologie", 0.4], ["neurologie", 0.3]],
  D: [["dermatovenerologie", 0.8]],
  G: [["obstetrica_ginecologie", 0.7], ["urologie", 0.6]],
  H: [["endocrinologie", 0.8]],
  J: [["boli_infectioase", 0.7], ["pneumologie", 0.4]],
  L: [["oncologie_medicala", 0.7], ["reumatologie", 0.5]],
  M: [["reumatologie", 0.7], ["ortopedie_traumatologie", 0.5]],
  N: [["neurologie", 0.7], ["psihiatrie", 0.6]],
  P: [["boli_infectioase", 0.6]],
  R: [["pneumologie", 0.8], ["alergologie", 0.5]],
  S: [["oftalmologie", 0.6], ["orl", 0.6]],
  V: [["medicina_familie", 0.3]],
};

const meds = await sql`
  SELECT cim_code, atc_code FROM tier1.medicines
  WHERE atc_code IS NOT NULL AND atc_code <> '' AND active = true
`;

let seeded = 0;
for (const m of meds) {
  const group = m.atc_code.trim().charAt(0).toUpperCase();
  const specialties = ATC1[group];
  if (!specialties) continue;
  for (const [specialty, weight] of specialties) {
    await sql`
      INSERT INTO tier1.medicine_specialty_hint (cim_code, specialty, weight, derived_from)
      VALUES (${m.cim_code}, ${specialty}, ${weight}, 'atc_heuristic')
      ON CONFLICT (cim_code, specialty)
      DO UPDATE SET weight = EXCLUDED.weight, derived_from = 'atc_heuristic'
    `;
    seeded++;
  }
}

console.log(`Seeded ${seeded} specialty hints across ${meds.length} medicines.`);
await sql.end();
