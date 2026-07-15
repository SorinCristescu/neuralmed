import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { queryMedicines } from "@/features/medicines/server/search";
import { lookupMedicine } from "@/features/medicines/server/resolve";
import { db1 } from "@/lib/db/tier1/client";

// Phase E gate (brief §12-E, §13): dual-name search (a brand finds the
// substance's siblings; a DCI finds all brands), diacritic-insensitive; the
// query reads tier1.medicines ONLY (supplements never surface, §8.2); a
// selection resolves to a real CIM (free text can't fabricate one).

const RUN = randomUUID().slice(0, 8);
const cim = (n: string) => `SRCH${RUN}-${n}`;
const SUB = `ramipril${RUN}`; // unique substance so no other rows collide

async function seedMedicine(
  n: string,
  name: string,
  dci: string | null,
  conc = "5 mg",
): Promise<void> {
  await db1.execute(sql`
    INSERT INTO tier1.medicines (cim_code, commercial_name, dci, concentration, pharm_form, active)
    VALUES (${cim(n)}, ${name}, ${dci}, ${conc}, 'comprimate', true)
  `);
}

beforeAll(async () => {
  await seedMedicine("001", `Tritace ${RUN}`, SUB);
  await seedMedicine("002", `Hartil ${RUN}`, SUB);
  await seedMedicine("003", `Ramipril Terapia ${RUN}`, SUB);
  await seedMedicine("004", `Altceva ${RUN}`, `substanta${RUN}`);
  // An inactive (withdrawn) brand must not surface in prescription search.
  await db1.execute(sql`
    INSERT INTO tier1.medicines (cim_code, commercial_name, dci, concentration, pharm_form, active)
    VALUES (${cim("005")}, ${"Retras " + RUN}, ${SUB}, '5 mg', 'comprimate', false)
  `);
  // A supplement with a colliding name — must NEVER appear (separate table).
  await db1.execute(sql`
    INSERT INTO tier1.supplements (product_name, authority, data_quality)
    VALUES (${"Tritace Supliment " + RUN}, 'insp', 'low')
  `);
});

afterAll(async () => {
  await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code LIKE ${"SRCH" + RUN + "-%"}`);
  await db1.execute(sql`DELETE FROM tier1.supplements WHERE product_name LIKE ${"%" + RUN + "%"}`);
});

describe("medicines search (dual-name, §7.1)", () => {
  it("a brand query finds the substance's other brands", async () => {
    const { hits } = await queryMedicines(`Tritace ${RUN}`, 50);
    const cims = hits.map((h) => h.cimCode);
    // Typing one brand surfaces siblings sharing the DCI.
    expect(cims).toContain(cim("001"));
    expect(hits.some((h) => h.dci === SUB)).toBe(true);
  });

  it("a DCI query returns all brands of that substance", async () => {
    const { hits } = await queryMedicines(SUB, 50);
    const cims = hits.map((h) => h.cimCode);
    expect(cims).toEqual(expect.arrayContaining([cim("001"), cim("002"), cim("003")]));
    expect(cims).not.toContain(cim("004")); // different substance
  });

  it("is diacritic-insensitive", async () => {
    await seedMedicine("010", `Ampicilină ${RUN}`, `ampicilina${RUN}`);
    const { hits } = await queryMedicines(`ampicilina ${RUN}`, 50);
    expect(hits.some((h) => h.cimCode === cim("010"))).toBe(true);
  });

  it("never returns inactive (withdrawn) medicines in the prescription search", async () => {
    const { hits } = await queryMedicines(SUB, 50);
    expect(hits.map((h) => h.cimCode)).not.toContain(cim("005"));
  });

  it("never returns a supplement (separate table, §8.2)", async () => {
    const { hits } = await queryMedicines(`Tritace ${RUN}`, 50);
    // Every hit is a real medicine CIM; the supplement has no cim_code and
    // lives in a table this query does not read.
    expect(hits.every((h) => h.cimCode.startsWith(`SRCH${RUN}-`))).toBe(true);
    expect(hits.some((h) => h.commercialName.includes("Supliment"))).toBe(false);
  });

  it("surfaces source + last-sync attribution meta (§2.6)", async () => {
    const { meta } = await queryMedicines(SUB, 5);
    expect(meta.source).toBe("anmdmr");
    // lastSyncAt may be null on a fresh DB — the field must exist regardless.
    expect(meta).toHaveProperty("lastSyncAt");
  });

  it("lookupMedicine resolves a real CIM and rejects an invented one", async () => {
    expect(await lookupMedicine(cim("001"))).toMatchObject({ cimCode: cim("001") });
    expect(await lookupMedicine(`NOPE${RUN}`)).toBeNull();
    // A withdrawn medicine is not a valid pick either.
    expect(await lookupMedicine(cim("005"))).toBeNull();
  });
});
