import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { runMedicinesSync, type SyncDeps } from "@/features/medicines/sync/engine";
import { db1 } from "@/lib/db/tier1/client";

import {
  ANMDMR_HEADERS,
  buildAnmdmrXlsx,
  type AnmdmrFixtureRow,
} from "../helpers/medicines-fixtures";

// Phase A gate (brief §12-A, §13): ANMDMR ingestion through the REAL
// pipeline from fixture bytes — idempotency (identical file → zero changes),
// schema drift (mutated header → abort + anomaly, nothing applied), and
// removal marking. scopeCimCodes confines the diff to this run's rows.

const RUN = randomUUID().slice(0, 8);
const cim = (n: string) => `TST${RUN}-${n}`;

const CIMS = [cim("001"), cim("002"), cim("003"), cim("004")];

const deps = (bytes: Uint8Array): SyncDeps => ({
  getBytes: async () => ({ bytes, sourceUrl: "fixture://anmdmr" }),
  uploadRaw: async () => null,
  scopeCimCodes: CIMS,
  previousRowsIn: null, // hermetic: don't compare fixture sizes to real runs
});

const V1: AnmdmrFixtureRow[] = [
  {
    cim: cim("001"),
    name: `Testazol ${RUN}`,
    dci: "testazolum",
    form: "comprimate",
    concentration: "5 mg",
    atc: "C09AA05",
    status: "autorizat",
    rcpUrl: `https://anm.ro/_/_RCP/RCP_${cim("001")}_2026.pdf`,
  },
  {
    cim: cim("002"),
    name: `Testopril ${RUN}`,
    dci: "testoprilum",
    form: "capsule",
    concentration: "10 mg",
    status: "autorizat",
  },
  {
    cim: cim("003"),
    name: `Vanish ${RUN}`,
    dci: "evanescum",
    status: "autorizat",
  },
];

async function medicineRows() {
  const rows = await db1.execute(sql`
    SELECT cim_code, commercial_name, dci, app_status, rcp_url, active
    FROM tier1.medicines WHERE cim_code LIKE ${"TST" + RUN + "-%"}
    ORDER BY cim_code
  `);
  return rows as unknown as {
    cim_code: string;
    commercial_name: string;
    dci: string | null;
    app_status: string | null;
    rcp_url: string | null;
    active: boolean;
  }[];
}

afterAll(async () => {
  await db1.execute(
    sql`DELETE FROM tier1.medicines WHERE cim_code LIKE ${"TST" + RUN + "-%"}`,
  );
  await db1.execute(sql`
    DELETE FROM tier1.med_sync_anomaly WHERE payload::text LIKE ${"%" + RUN + "%"}
  `);
  await db1.execute(sql`
    DELETE FROM tier1.med_source_snapshot WHERE source_url = 'fixture://anmdmr'
  `);
});

describe("ANMDMR sync pipeline", () => {
  it("ingests a fresh nomenclator file (outcome=applied)", async () => {
    const bytes = await buildAnmdmrXlsx(V1);
    const result = await runMedicinesSync("anmdmr", deps(bytes));

    expect(result.outcome).toBe("applied");
    expect(result.counts).toMatchObject({ rowsIn: 3, added: 3, changed: 0, removed: 0 });

    const rows = await medicineRows();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      cim_code: cim("001"),
      commercial_name: `Testazol ${RUN}`,
      dci: "testazolum",
      app_status: "autorizat",
      rcp_url: `https://anm.ro/_/_RCP/RCP_${cim("001")}_2026.pdf`,
      active: true,
    });
  });

  it("is idempotent: identical content → zero changes, identical bytes → unchanged (§2.5)", async () => {
    // exceljs zip output is not byte-stable (embedded timestamps), so this
    // exercises BOTH idempotency layers: same logical content in new bytes
    // applies with zero changes; the very same bytes re-run is a hash no-op.
    const bytes = await buildAnmdmrXlsx(V1);
    const sameContent = await runMedicinesSync("anmdmr", deps(bytes));
    expect(sameContent.outcome).toBe("applied");
    expect(sameContent.counts).toMatchObject({ added: 0, changed: 0, removed: 0 });

    const sameBytes = await runMedicinesSync("anmdmr", deps(bytes));
    expect(sameBytes.outcome).toBe("unchanged");
    expect((await medicineRows()).filter((r) => r.active)).toHaveLength(3);
  });

  it("a mutated header aborts the run: anomaly schema_drift, nothing applied (§2.4)", async () => {
    const mutated = [...ANMDMR_HEADERS];
    mutated[1] = "Denumire produs"; // upstream renamed a column
    const newRow: AnmdmrFixtureRow = {
      cim: cim("004"),
      name: `Ghost ${RUN}`,
      status: "autorizat",
    };
    const bytes = await buildAnmdmrXlsx([...V1, newRow], mutated);
    const result = await runMedicinesSync("anmdmr", deps(bytes));

    expect(result.outcome).toBe("escalated");
    expect(result.anomalies).toEqual(["schema_drift"]);

    const anomalies = await db1.execute(sql`
      SELECT kind, payload FROM tier1.med_sync_anomaly
      WHERE run_id = ${result.runId}
    `);
    const rows = anomalies as unknown as { kind: string; payload: { observedHeaders: string[] } }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("schema_drift");
    expect(rows[0].payload.observedHeaders).toContain("denumire produs");

    // Nothing applied: the new medicine in the drifted file must NOT exist.
    expect((await medicineRows()).map((r) => r.cim_code)).not.toContain(cim("004"));
  });

  it("a disappeared medicine is marked inactive, existing data preserved", async () => {
    // v2 drops cim 003 and edits 001's concentration.
    const v2 = [
      { ...V1[0], concentration: "10 mg" },
      V1[1],
    ];
    const result = await runMedicinesSync("anmdmr", deps(await buildAnmdmrXlsx(v2)));

    expect(result.outcome).toBe("applied");
    expect(result.counts).toMatchObject({ added: 0, changed: 1, removed: 1 });

    const rows = await medicineRows();
    const gone = rows.find((r) => r.cim_code === cim("003"));
    expect(gone?.active).toBe(false); // still queryable — history, not deletion
    expect(rows.find((r) => r.cim_code === cim("002"))?.active).toBe(true);
  });

  it("a row missing its CIM code escalates parse_error and applies nothing", async () => {
    const bytes = await buildAnmdmrXlsx([
      V1[1],
      { cim: "", name: `Broken ${RUN}` },
    ]);
    const result = await runMedicinesSync("anmdmr", deps(bytes));

    expect(result.outcome).toBe("escalated");
    expect(result.anomalies).toEqual(["parse_error"]);
  });

  it("an unavailable source is a normal state: outcome=source_unavailable, no anomaly (§5.4)", async () => {
    const result = await runMedicinesSync("anmdmr", {
      getBytes: async () => ({ unavailable: true, sourceUrl: "fixture://down" }),
      uploadRaw: async () => null,
    });
    expect(result.outcome).toBe("source_unavailable");
    expect(result.anomalies).toEqual([]);
  });
});
