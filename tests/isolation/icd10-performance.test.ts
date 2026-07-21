import { describe, expect, it } from "vitest";

import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// The search action (src/features/forms/server/icd10.ts) is a "use server"
// module (unimportable under vitest) — the timing loop runs its exact SQL.
async function searchIcd10Sql(q: string, limit = 20) {
  return (await db1.execute(sql`
    SELECT code, label_ro
    FROM tier1.icd10_codes
    WHERE code ILIKE ${q + "%"}
       OR public.f_unaccent(label_ro) ILIKE public.f_unaccent(CAST(${"%" + q + "%"} AS text))
       OR public.f_unaccent(label_ro) OPERATOR(public.%) public.f_unaccent(CAST(${q} AS text))
    ORDER BY
      (code ILIKE ${q + "%"}) DESC,
      (public.f_unaccent(label_ro) ILIKE public.f_unaccent(CAST(${q + "%"} AS text))) DESC,
      public.similarity(public.f_unaccent(label_ro), public.f_unaccent(CAST(${q} AS text))) DESC,
      code
    LIMIT ${limit}
  `)) as unknown as { code: string; label_ro: string }[];
}

// TASK-080 — the ICD-10 latency budget (NFR: p95 < 150 ms server-side).
// Two guards, deliberately different in strictness:
//   1. PLAN: the trigram/unaccent index must actually be used — index loss
//      (a migration regression) is the way this budget silently dies.
//      Asserted hard.
//   2. TIMING: measured and reported; asserted only against a generous
//      wall-clock bound, because this suite may run against a REMOTE dev DB
//      where network RTT dominates. The true p95 gate belongs to staging
//      monitoring on a co-located deployment.

describe("ICD-10 search performance", () => {
  it("the nomenclature is loaded (search is meaningful)", async () => {
    const [row] = (await db1.execute(
      sql`select count(*)::int as n from tier1.icd10_codes`,
    )) as unknown as { n: number }[];
    // Skip-signal: an empty shadow DB can't exercise the plan or timing.
    expect(row.n).toBeGreaterThan(0);
  });

  it("PLAN: the label search hits the trigram index, not a seq scan", async () => {
    const [{ n }] = (await db1.execute(
      sql`select count(*)::int as n from tier1.icd10_codes`,
    )) as unknown as { n: number }[];
    if (n < 1000) return; // planner rightly seq-scans tiny tables

    const plan = (await db1.execute(sql`
      explain (format json)
      select code, label_ro from tier1.icd10_codes
      where public.f_unaccent(label_ro) operator(public.%) public.f_unaccent('hipertensiune')
    `)) as unknown as { "QUERY PLAN": unknown }[];
    const text = JSON.stringify(plan);
    expect(text).toContain("icd10_codes_label_trgm_idx");
  });

  it("TIMING: 20 searches complete and report their p95", async () => {
    const [{ n }] = (await db1.execute(
      sql`select count(*)::int as n from tier1.icd10_codes`,
    )) as unknown as { n: number }[];
    if (n < 1000) return;

    const queries = [
      "hipertensiune",
      "diabet",
      "astm",
      "fractura",
      "I10",
      "pneumonie",
      "anemie",
      "migrena",
      "gastrita",
      "lombalgie",
    ];
    const times: number[] = [];
    for (let round = 0; round < 2; round++) {
      for (const q of queries) {
        const t0 = performance.now();
        const result = await searchIcd10Sql(q);
        times.push(performance.now() - t0);
        expect(Array.isArray(result)).toBe(true);
      }
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95) - 1] ?? times.at(-1)!;
    const median = times[Math.floor(times.length / 2)];
    console.log(
      `[icd10-perf] n=${times.length} median=${median.toFixed(1)}ms p95=${p95.toFixed(1)}ms ` +
        `(includes network RTT to the test DB; NFR budget is 150ms server-side)`,
    );
    // Generous wall-clock guard: catches an index regression (hundreds of
    // ms) without flaking on remote-DB latency.
    expect(p95).toBeLessThan(1000);
  });
});
