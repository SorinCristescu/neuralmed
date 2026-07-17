import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { resolveAnomaly } from "@/features/medicines/server/anomalies";
import { recordPrescribedCims } from "@/features/medicines/sync/prescribed-count";
import {
  runMedicinesSync,
  type SyncDeps,
} from "@/features/medicines/sync/engine";
import { db1 } from "@/lib/db/tier1/client";

import {
  buildAnmdmrXlsx,
  type AnmdmrFixtureRow,
} from "../helpers/medicines-fixtures";

// Phase C gate (brief §12-C, §13): classification escalates ambiguous change
// and blocks the apply; routine change auto-applies; a withdrawn-but-
// prescribed medicine escalates; a mid-apply failure rolls back fully; the
// prescribed-count read touches no patient identifiers.

const RUN = randomUUID().slice(0, 8);
const cim = (n: string) => `ANO${RUN}-${n}`;
const CIMS = Array.from({ length: 60 }, (_, i) => cim(String(i).padStart(3, "0")));

const deps = (bytes: Uint8Array, extra: Partial<SyncDeps> = {}): SyncDeps => ({
  getBytes: async () => ({ bytes, sourceUrl: `fixture://ano-${randomUUID()}` }),
  uploadRaw: async () => null,
  scopeCimCodes: CIMS,
  previousRowsIn: null,
  ...extra,
});

const med = (n: string, over: Partial<AnmdmrFixtureRow> = {}): AnmdmrFixtureRow => ({
  cim: cim(n),
  name: `Ano ${RUN} ${n}`,
  dci: "anodinum",
  status: "autorizat",
  ...over,
});

// A 60-row baseline so mass_change (>25% of ≥50 rows) can actually trigger.
const BASELINE = Array.from({ length: 60 }, (_, i) => med(String(i).padStart(3, "0")));

async function activeCims(): Promise<string[]> {
  const rows = await db1.execute(sql`
    SELECT cim_code FROM tier1.medicines
    WHERE cim_code LIKE ${"ANO" + RUN + "-%"} AND active = true
    ORDER BY cim_code
  `);
  return (rows as unknown as { cim_code: string }[]).map((r) => r.cim_code);
}

async function openAnomalyKinds(runId: string): Promise<string[]> {
  const rows = await db1.execute(sql`
    SELECT kind FROM tier1.med_sync_anomaly WHERE run_id = ${runId}
  `);
  return (rows as unknown as { kind: string }[]).map((r) => r.kind);
}

afterAll(async () => {
  await db1.execute(sql`DELETE FROM tier1.medicine_prices WHERE cim_code LIKE ${"ANO" + RUN + "-%"}`);
  await db1.execute(sql`DELETE FROM tier1.medicine_prescription_stats WHERE cim_code LIKE ${"ANO" + RUN + "-%"}`);
  await db1.execute(sql`DELETE FROM tier1.med_sync_anomaly WHERE payload::text LIKE ${"%" + RUN + "%"}`);
  await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code LIKE ${"ANO" + RUN + "-%"}`);
  await db1.execute(sql`DELETE FROM tier1.med_source_snapshot WHERE source_url LIKE 'fixture://ano-%'`);
});

describe("classification + anomaly queue", () => {
  it("seeds a 60-medicine baseline (routine bootstrap auto-applies)", async () => {
    const result = await runMedicinesSync("anmdmr", deps(await buildAnmdmrXlsx(BASELINE)));
    expect(result.outcome).toBe("applied");
    expect(await activeCims()).toHaveLength(60);
  });

  it("a synthetic mass-change file escalates mass_change instead of applying", async () => {
    // Rename >25% of the 60 medicines in one file.
    const mutated = BASELINE.map((m, i) =>
      i < 20 ? { ...m, name: `${m.name} REBRAND` } : m,
    );
    const result = await runMedicinesSync("anmdmr", deps(await buildAnmdmrXlsx(mutated)));
    expect(result.outcome).toBe("escalated");
    expect(result.anomalies).toContain("mass_change");
    // Names unchanged in the DB — nothing applied.
    const rebrand = await db1.execute(sql`
      SELECT count(*)::int AS n FROM tier1.medicines
      WHERE cim_code LIKE ${"ANO" + RUN + "-%"} AND commercial_name LIKE '%REBRAND%'
    `);
    expect((rebrand as unknown as { n: number }[])[0].n).toBe(0);
  });

  it("a withdrawn-but-prescribed medicine escalates withdrawn_active_medicine", async () => {
    // Record cim 002 as prescribed (anonymous tier1 aggregate), then remove
    // it from the nomenclator.
    await recordPrescribedCims([cim("002")]);
    const withoutOne = BASELINE.filter((m) => m.cim !== cim("002"));
    const result = await runMedicinesSync("anmdmr", deps(await buildAnmdmrXlsx(withoutOne)));
    expect(result.outcome).toBe("escalated");
    expect(result.anomalies).toContain("withdrawn_active_medicine");
    // cim 002 is still active — the removal was NOT applied.
    expect(await activeCims()).toContain(cim("002"));
  });

  it("resolving that anomaly with 'apply' replays the staged snapshot", async () => {
    const [open] = (await db1.execute(sql`
      SELECT id FROM tier1.med_sync_anomaly
      WHERE kind = 'withdrawn_active_medicine' AND resolved = false
        AND payload::text LIKE ${"%" + RUN + "%"}
      ORDER BY created_at DESC LIMIT 1
    `)) as unknown as { id: string }[];
    expect(open?.id).toBeTruthy();

    const result = await resolveAnomaly("operator-clerk-id", {
      anomalyId: open.id,
      decision: "apply",
    });
    expect(result).toMatchObject({ ok: true, applied: true });
    // Now the removal took effect: cim 002 is inactive.
    expect(await activeCims()).not.toContain(cim("002"));
  });

  it("atomicity: a mid-apply failure rolls back completely (§2.3)", async () => {
    const before = await activeCims();
    // A brand-new medicine plus a fault injected inside the apply transaction.
    const withNew = [...BASELINE, med("999", { name: `Ano ${RUN} 999 NEWLY` })];
    await expect(
      runMedicinesSync(
        "anmdmr",
        deps(await buildAnmdmrXlsx(withNew), {
          duringApply: () => {
            throw new Error("injected mid-apply failure");
          },
        }),
      ),
    ).rejects.toThrow(/injected/);
    // The new medicine must NOT have been inserted — full rollback.
    const after = await activeCims();
    expect(after).toEqual(before);
    expect(after).not.toContain(cim("999"));
  });

  it("the prescribed-count read exposes no patient identifiers (§11)", async () => {
    // Structural proof: the source table has no patient/practice columns.
    const cols = await db1.execute(sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'tier1' AND table_name = 'medicine_prescription_stats'
      ORDER BY column_name
    `);
    const names = (cols as unknown as { column_name: string }[]).map((c) => c.column_name);
    expect(names).toEqual(["cim_code", "count", "month"]);
    expect(names).not.toContain("patient_id");
    expect(names).not.toContain("patient_ref");
    expect(names).not.toContain("practice_id");
  });
});
