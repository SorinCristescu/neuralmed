import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { TERMINOLOGY_SEED } from "../../db/seeds/terminology-ro";

// Controlled terminology (W1, migration 0059). Spec:
// docs/patient-record-implementation-en.md §4, phase gate at :1150-1151:
//
//   "the same code renders as label_patient in the portal and label_clinical
//    in the app; search finds an item by a lay synonym; an uncoded entry is
//    marked and logged, never auto-mapped."
//
// These assertions exist because the whole point of the table is that a
// patient's declaration and a physician's record are THE SAME DATA. If the two
// labels ever collapse into one, or search stops finding "augmentin", the
// table still looks fine and the product silently stops working.

const search = async (q: string) =>
  (await db1.execute(sql`
    SELECT terminology_code, code, label_patient, label_clinical
    FROM tier1.terminology_item
    WHERE active AND public.f_unaccent(
            label_patient || ' ' || label_clinical || ' ' ||
            COALESCE(public.f_text_array_join(synonyms, ' '), ''))
          ILIKE public.f_unaccent(${"%" + q + "%"})
  `)) as unknown as {
    terminology_code: string;
    code: string;
    label_patient: string;
    label_clinical: string;
  }[];

describe("controlled terminology (0059)", () => {
  it("seeds the seven platform lists", async () => {
    const rows = (await db1.execute(sql`
      SELECT code FROM tier1.terminology ORDER BY code
    `)) as unknown as { code: string }[];
    expect(rows.map((r) => r.code)).toEqual([
      "allergen",
      "allergy_reaction",
      "condition",
      "family_condition",
      "immunisation",
      "procedure",
      "risk_factor",
    ]);
  });

  it("finds an entry by a lay synonym, not just its labels (§4.2)", async () => {
    // A patient types the brand they were given, or the word their
    // grandmother used. Neither appears in either label.
    const cases: [string, string][] = [
      ["augmentin", "alg.peniciline"],
      ["zahar", "cond.dm2"],
      ["pojar", "vac.ror"],
      ["creveti", "alg.crustacee"],
      ["sforait", "cond.apnee_somn"],
    ];
    for (const [query, expected] of cases) {
      const hits = await search(query);
      expect(hits.map((h) => h.code), `"${query}" should find ${expected}`).toContain(
        expected,
      );
    }
  });

  it("search is diacritic-insensitive in both directions", async () => {
    // Romanian keyboards are not universal: "penicilina" must find an entry
    // labelled "Penicilină".
    const bare = await search("penicilina");
    const accented = await search("penicilină");
    expect(bare.map((h) => h.code)).toContain("alg.peniciline");
    expect(accented.map((h) => h.code)).toContain("alg.peniciline");
  });

  it("carries two distinct labels per code — the portal and the cabinet differ", async () => {
    const [item] = await search("alg.peniciline").then(() =>
      db1.execute(sql`
        SELECT label_patient, label_clinical FROM tier1.terminology_item
        WHERE terminology_code = 'allergen' AND code = 'alg.peniciline'
      `),
    ) as unknown as { label_patient: string; label_clinical: string }[];
    expect(item.label_patient).toBe("Penicilină și antibiotice înrudite");
    expect(item.label_clinical).toBe("Alergie la peniciline");
    expect(item.label_patient).not.toBe(item.label_clinical);
  });

  it("every seeded ICD-10 binding resolves against the nomenclature", async () => {
    // A binding that points nowhere is how a "coded" record quietly becomes
    // free text again. This is the assertion that caught Z87.891 — an
    // ICD-10-CM code seeded against the AM edition Romania reports on.
    const codes = [
      ...new Set(
        Object.values(TERMINOLOGY_SEED)
          .flat()
          .map((i) => i.icd10Code)
          .filter(Boolean) as string[],
      ),
    ];
    expect(codes.length).toBeGreaterThan(50);
    const found = (await db1.execute(sql`
      SELECT code FROM tier1.icd10_codes
      WHERE code IN (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})
    `)) as unknown as { code: string }[];
    const missing = codes.filter((c) => !found.some((f) => f.code === c));
    expect(missing, `dangling ICD-10 bindings: ${missing.join(", ")}`).toEqual([]);
  });

  it("keeps the code as identity — external codes are bindings, not keys", async () => {
    // Audit R8: a clinical row must reference terminology_item.code, so that
    // adopting a licensed vocabulary later is an additive column rather than a
    // rewrite. Two entries may legitimately share an ICD-10 binding; they may
    // never share a code within a list.
    const dupes = (await db1.execute(sql`
      SELECT terminology_code, code, count(*)::int AS n
      FROM tier1.terminology_item GROUP BY 1, 2 HAVING count(*) > 1
    `)) as unknown as { code: string }[];
    expect(dupes).toEqual([]);

    const shared = (await db1.execute(sql`
      SELECT icd10_code, count(*)::int AS n FROM tier1.terminology_item
      WHERE icd10_code IS NOT NULL GROUP BY 1 HAVING count(*) > 1 LIMIT 1
    `)) as unknown as { icd10_code: string; n: number }[];
    // `condition` and `family_condition` both bind I10 — legitimate, and proof
    // the external code is not doing identity work.
    expect(shared.length).toBeGreaterThan(0);
  });

  it("a practice extension is scoped to its practice (tier1 has no FORCE RLS)", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_term_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Terminologie",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });

    await db1.execute(sql`
      INSERT INTO tier1.practice_terminology_item
        (practice_id, terminology_code, code, label_patient, label_clinical)
      VALUES (${practice.id}, 'allergen', 'local.test',
              'Alergen local', 'Alergen definit local')
    `);

    // The application layer is the only thing scoping tier1 — assert the
    // predicate every query must carry actually discriminates.
    const mine = (await db1.execute(sql`
      SELECT code FROM tier1.practice_terminology_item WHERE practice_id = ${practice.id}
    `)) as unknown as { code: string }[];
    expect(mine.map((r) => r.code)).toContain("local.test");

    const other = (await db1.execute(sql`
      SELECT code FROM tier1.practice_terminology_item
      WHERE practice_id = ${randomUUID()}
    `)) as unknown as { code: string }[];
    expect(other).toHaveLength(0);

    await db1.execute(sql`DELETE FROM tier1.practices WHERE id = ${practice.id}`);
    const afterCascade = (await db1.execute(sql`
      SELECT code FROM tier1.practice_terminology_item WHERE practice_id = ${practice.id}
    `)) as unknown as { code: string }[];
    expect(afterCascade).toHaveLength(0);
  });
});
