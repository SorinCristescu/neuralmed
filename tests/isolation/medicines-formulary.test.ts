import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bumpFormularyUse, setPinned } from "@/features/medicines/server/formulary";
import { queryMedicines } from "@/features/medicines/server/search";
import { db1 } from "@/lib/db/tier1/client";

// Phase G gate (brief §12-G, §13): search returns the FULL nomenclator
// regardless of specialty (no restrictive filter, §2.8); a pinned entry
// outranks a heuristic hint; prescribing raises a medicine in that
// physician's subsequent ordering; hints are suggestions, never filters.

const RUN = randomUUID().slice(0, 8);
const TERM = `formu${RUN}`; // all four brands share this searchable token
const cim = (n: string) => `FORM${RUN}-${n}`;
const CIMS = ["A", "B", "C", "D"].map(cim);
const practiceId = randomUUID();
const physicianId = randomUUID();
const otherPhysician = randomUUID();

async function seedMed(suffix: string, atc: string): Promise<void> {
  await db1.execute(sql`
    INSERT INTO tier1.medicines (cim_code, commercial_name, dci, concentration, pharm_form, atc_code, active)
    VALUES (${cim(suffix)}, ${TERM + " " + suffix}, ${"subst" + RUN}, '5 mg', 'comprimate', ${atc}, true)
  `);
}

beforeAll(async () => {
  await seedMed("A", "C09AA05"); // cardiology ATC
  await seedMed("B", "C07AB02");
  await seedMed("C", "N06AB03"); // nervous system ATC
  await seedMed("D", "A10BA02");
  // Specialty hint: only D is hinted for 'cardiologie' (weight 0.8).
  await db1.execute(sql`
    INSERT INTO tier1.medicine_specialty_hint (cim_code, specialty, weight, derived_from)
    VALUES (${cim("D")}, 'cardiologie', 0.800, 'atc_heuristic')
  `);
});

afterAll(async () => {
  await db1.execute(sql`DELETE FROM tier1.practice_formulary WHERE practice_id = ${practiceId}`);
  await db1.execute(sql`DELETE FROM tier1.medicine_specialty_hint WHERE cim_code LIKE ${"FORM" + RUN + "-%"}`);
  await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code LIKE ${"FORM" + RUN + "-%"}`);
});

const rankCtx = (specialty: string | null = null) => ({
  practiceId,
  physicianId,
  specialty,
});

async function orderedCims(specialty: string | null = null): Promise<string[]> {
  const { hits } = await queryMedicines(TERM, 50, rankCtx(specialty));
  return hits.filter((h) => h.cimCode.startsWith(`FORM${RUN}-`)).map((h) => h.cimCode);
}

describe("formulary ranking (never a filter, §2.8)", () => {
  it("returns the full set regardless of specialty (no restrictive predicate)", async () => {
    const none = await orderedCims(null);
    const cardio = await orderedCims("cardiologie");
    const nefro = await orderedCims("nefrologie");
    // Every specialty sees all four brands — specialty reorders, never hides.
    expect(none.sort()).toEqual([...CIMS].sort());
    expect(cardio.sort()).toEqual([...CIMS].sort());
    expect(nefro.sort()).toEqual([...CIMS].sort());
  });

  it("a specialty hint lifts the hinted medicine when that specialty is active", async () => {
    // D is hinted for cardiologie → it ranks above the un-hinted A/B/C.
    const cardio = await orderedCims("cardiologie");
    expect(cardio[0]).toBe(cim("D"));
  });

  it("a pinned entry outranks a heuristic hint", async () => {
    // Pin A for this physician; even under 'cardiologie' (which hints D), the
    // explicit pin wins.
    await setPinned(practiceId, physicianId, cim("A"), true);
    const cardio = await orderedCims("cardiologie");
    expect(cardio[0]).toBe(cim("A")); // pin > hint
    await setPinned(practiceId, physicianId, cim("A"), false);
  });

  it("prescribing raises a medicine in THAT physician's subsequent ordering", async () => {
    // C has no hint and no pin. Prescribe it a few times → use_count lifts it.
    await bumpFormularyUse(practiceId, physicianId, [cim("C")]);
    await bumpFormularyUse(practiceId, physicianId, [cim("C")]);
    const mine = await orderedCims(null);
    expect(mine[0]).toBe(cim("C"));

    // Another physician's ordering is unaffected — usage is personal (§7.4).
    const { hits } = await queryMedicines(TERM, 50, {
      practiceId,
      physicianId: otherPhysician,
      specialty: null,
    });
    const theirs = hits
      .filter((h) => h.cimCode.startsWith(`FORM${RUN}-`))
      .map((h) => h.cimCode);
    expect(theirs[0]).not.toBe(cim("C")); // no learned boost for them
    expect(theirs.sort()).toEqual([...CIMS].sort()); // still the full set
  });

  it("use_count is idempotent per confirmed CIM set (deduped)", async () => {
    await bumpFormularyUse(practiceId, physicianId, [cim("B"), cim("B")]);
    const [row] = (await db1.execute(sql`
      SELECT use_count FROM tier1.practice_formulary
      WHERE practice_id = ${practiceId} AND physician_id = ${physicianId}
        AND cim_code = ${cim("B")}
    `)) as unknown as { use_count: number }[];
    expect(row.use_count).toBe(1); // duplicate CIMs in one note count once
  });
});
