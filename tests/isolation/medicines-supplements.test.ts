import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { queryMedicines } from "@/features/medicines/server/search";
import { db1 } from "@/lib/db/tier1/client";

// Phase H gate (brief §8, §12-H): the supplements ENTITY BOUNDARY is built
// now (ingestion deferred). A supplement can NEVER reach medicine autocomplete
// or the prescription field. Enforced STRUCTURALLY: separate table, NO foreign
// key to tier1.medicines, and the search reads tier1.medicines only.

const RUN = randomUUID().slice(0, 8);

afterAll(async () => {
  await db1.execute(sql`DELETE FROM tier1.supplements WHERE product_name LIKE ${"%" + RUN + "%"}`);
});

describe("supplements boundary (§8.2)", () => {
  it("tier1.supplements has NO foreign key to tier1.medicines", async () => {
    const fks = await db1.execute(sql`
      SELECT ccu.table_name AS referenced_table
      FROM information_schema.table_constraints tc
      JOIN information_schema.constraint_column_usage ccu
        ON tc.constraint_name = ccu.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_schema = 'tier1'
        AND tc.table_name = 'supplements'
    `);
    const referenced = (fks as unknown as { referenced_table: string }[]).map(
      (r) => r.referenced_table,
    );
    // The only FK a supplement may carry is to the shared source-snapshot
    // table (provenance) — NEVER to medicines.
    expect(referenced).not.toContain("medicines");
  });

  it("a supplement never surfaces in medicine autocomplete (separate table)", async () => {
    // Seed a supplement whose name collides with a real search term.
    await db1.execute(sql`
      INSERT INTO tier1.supplements (product_name, authority, data_quality)
      VALUES (${"Vitamina " + RUN}, 'insp', 'low')
    `);
    // Also seed a real medicine with the SAME token so the query returns hits.
    const cim = `SUPP${RUN}`;
    await db1.execute(sql`
      INSERT INTO tier1.medicines (cim_code, commercial_name, active)
      VALUES (${cim}, ${"Vitamina " + RUN + " comprimate"}, true)
    `);
    try {
      const { hits } = await queryMedicines(`Vitamina ${RUN}`, 50);
      // The medicine is found; the supplement is not (it lives in a table the
      // query never reads, and it has no cim_code to return).
      expect(hits.some((h) => h.cimCode === cim)).toBe(true);
      expect(hits.every((h) => typeof h.cimCode === "string" && h.cimCode !== "")).toBe(true);
    } finally {
      await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code = ${cim}`);
    }
  });
});
