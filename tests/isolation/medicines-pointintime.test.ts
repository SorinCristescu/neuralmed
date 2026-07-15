import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { resolveMedicineAt } from "@/features/medicines/server/resolve";
import { runMedicinesSync, type SyncDeps } from "@/features/medicines/sync/engine";
import { db1 } from "@/lib/db/tier1/client";

import {
  buildAnmdmrXlsx,
  buildCanamedXlsx,
  buildCnasXlsx,
} from "../helpers/medicines-fixtures";

// Phase B gate (brief §12-B, §13 point-in-time): a prescription dated in a
// past month resolves THAT month's price and sublist, not today's. Exercises
// the REAL pipeline: ANMDMR identity → CANAMED price v1/v2 → CNAS
// reimbursement v1/v2 → resolveMedicineAt.

const RUN = randomUUID().slice(0, 8);
const CIM = `PIT${RUN}-001`;

const deps = (bytes: Uint8Array, extra: Partial<SyncDeps> = {}): SyncDeps => ({
  getBytes: async () => ({ bytes, sourceUrl: `fixture://pit-${randomUUID()}` }),
  uploadRaw: async () => null,
  scopeCimCodes: [CIM],
  previousRowsIn: null, // hermetic: don't compare fixture sizes to real runs
  ...extra,
});

afterAll(async () => {
  await db1.execute(sql`DELETE FROM tier1.medicine_prices WHERE cim_code = ${CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicine_reimbursement WHERE cim_code = ${CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code = ${CIM}`);
  await db1.execute(sql`DELETE FROM tier1.med_source_snapshot WHERE source_url LIKE 'fixture://pit-%'`);
  await db1.execute(sql`DELETE FROM tier1.med_sync_anomaly WHERE payload::text LIKE ${"%" + RUN + "%"}`);
});

describe("point-in-time price + reimbursement resolution", () => {
  it("seeds identity, two price versions and two reimbursement versions", async () => {
    const identity = await runMedicinesSync(
      "anmdmr",
      deps(await buildAnmdmrXlsx([{ cim: CIM, name: `Pit ${RUN}`, dci: "pitum" }])),
    );
    expect(identity.outcome).toBe("applied");

    // March price 10.50, July price 12.00
    const p1 = await runMedicinesSync(
      "canamed",
      deps(await buildCanamedXlsx([{ cim: CIM, retail: "10,50", validFrom: "01.03.2026" }])),
    );
    expect(p1.outcome).toBe("applied");
    const p2 = await runMedicinesSync(
      "canamed",
      deps(await buildCanamedXlsx([{ cim: CIM, retail: "12,00", validFrom: "01.07.2026" }])),
    );
    expect(p2.outcome).toBe("applied");
    expect(p2.counts).toMatchObject({ added: 1, changed: 1 }); // v1 closed, v2 opened

    // March sublist B / 50%, July sublist C1 / 20% (ordinance dates, §4.5)
    const r1 = await runMedicinesSync(
      "cnas",
      deps(await buildCnasXlsx([{ cim: CIM, sublist: "B", referencePrice: "8,00", copay: "50" }]), {
        validFrom: "2026-03-01",
      }),
    );
    expect(r1.outcome).toBe("applied");
    const r2 = await runMedicinesSync(
      "cnas",
      deps(await buildCnasXlsx([{ cim: CIM, sublist: "B", referencePrice: "7,00", copay: "20" }]), {
        validFrom: "2026-07-01",
      }),
    );
    expect(r2.outcome).toBe("applied");
  });

  it("a March date resolves March's price and reimbursement, not today's (§2.2)", async () => {
    const resolved = await resolveMedicineAt(CIM, "2026-03-15");
    expect(resolved).toMatchObject({
      cimCode: CIM,
      priceRetail: "10.5000",
      sublist: "B",
      referencePrice: "8.0000",
      copayPercent: "50.00",
      asOfDate: "2026-03-15",
    });
  });

  it("a current date resolves the July versions", async () => {
    const resolved = await resolveMedicineAt(CIM, "2026-07-15");
    expect(resolved).toMatchObject({
      priceRetail: "12.0000",
      referencePrice: "7.0000",
      copayPercent: "20.00",
    });
  });

  it("a date before any version resolves NULLs, never a later value", async () => {
    const resolved = await resolveMedicineAt(CIM, "2026-01-15");
    expect(resolved).toMatchObject({
      cimCode: CIM,
      priceRetail: null,
      sublist: null,
    });
  });

  it("re-ingesting the same price list creates zero new versions (§2.5)", async () => {
    const again = await runMedicinesSync(
      "canamed",
      deps(await buildCanamedXlsx([{ cim: CIM, retail: "12,00", validFrom: "01.07.2026" }])),
    );
    expect(again.outcome).toBe("applied");
    expect(again.counts).toMatchObject({ added: 0, changed: 0 });
    const versions = await db1.execute(
      sql`SELECT count(*)::int AS n FROM tier1.medicine_prices WHERE cim_code = ${CIM}`,
    );
    expect((versions as unknown as { n: number }[])[0].n).toBe(2);
  });

  it("a price row for an unknown CIM escalates parse_error, applies nothing (§1 join key)", async () => {
    const result = await runMedicinesSync(
      "canamed",
      deps(await buildCanamedXlsx([{ cim: `GHOST${RUN}`, retail: "5,00", validFrom: "01.07.2026" }])),
    );
    expect(result.outcome).toBe("escalated");
    expect(result.anomalies).toEqual(["parse_error"]);
  });
});
