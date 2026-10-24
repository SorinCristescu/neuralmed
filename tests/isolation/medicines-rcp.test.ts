import { randomInt } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { ingestRcpForMedicine, type RcpDeps } from "@/features/medicines/rcp/ingest";
import { queryCurrentRcp } from "@/features/medicines/server/rcp";
import { db1 } from "@/lib/db/tier1/client";

// Phase F gate (brief §12-F): ingest → slice → version. A new upstream PDF
// supersedes the old; the served text matches the served version; a malformed
// PDF sets slice_ok=false and the read path returns no guessed excerpt.

// Shaped like a real CIM code (a letter + 8 digits): the digits must never be
// read as the RCP version date.
const CIM = `W${randomInt(10_000_000, 100_000_000)}`;

const GOOD_V1 = `4.5 Interacțiuni cu alte medicamente și alte forme de interacțiune

Versiunea 1: nu se asociază cu litiu.

4.6 Fertilitatea, sarcina și alăptarea`;

const GOOD_V2 = `4.5 Interacțiuni cu alte medicamente și alte forme de interacțiune

Versiunea 2: text actualizat despre interacțiuni.

4.6 Fertilitatea, sarcina și alăptarea`;

const MALFORMED = `Document ilizibil fără structură de secțiuni.`;

// Injected deps: distinct bytes per text so sha256 differs; no network, no
// object storage, no unpdf (extractText is the identity of our fixture text).
const deps = (text: string): RcpDeps => ({
  fetchPdf: async () => new TextEncoder().encode(text),
  extractText: async (bytes) => new TextDecoder().decode(bytes),
  uploadRaw: async () => null,
});

async function seedMedicine(): Promise<void> {
  await db1.execute(sql`
    INSERT INTO tier1.medicines (cim_code, commercial_name, active)
    VALUES (${CIM}, ${"RcpMed " + CIM}, true)
  `);
}

afterAll(async () => {
  await db1.execute(sql`DELETE FROM tier1.medicine_rcp WHERE cim_code = ${CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code = ${CIM}`);
});

describe("RCP ingestion + versioning", () => {
  it("ingests v1, extracts and slices §4.5, and serves it verbatim", async () => {
    await seedMedicine();
    const r1 = await ingestRcpForMedicine(
      CIM,
      "https://anm.ro/_/_RCP/RCP_" + CIM + "_2026-01-01.pdf",
      deps(GOOD_V1),
    );
    expect(r1).toMatchObject({ outcome: "ingested", sliceOk: true });

    const view = await queryCurrentRcp(CIM);
    expect(view).not.toBeNull();
    expect(view!.sliceOk).toBe(true);
    expect(view!.section45).toContain("Versiunea 1");
    expect(view!.section45).not.toContain("4.6"); // boundary excluded
    expect(view!.rcpVersion).toBe("2026-01-01");
  });

  it("re-ingesting identical bytes is a no-op (unchanged)", async () => {
    const again = await ingestRcpForMedicine(
      CIM,
      "https://anm.ro/_/_RCP/RCP_" + CIM + "_2026-01-01.pdf",
      deps(GOOD_V1),
    );
    expect(again.outcome).toBe("unchanged");
    const count = await db1.execute(
      sql`SELECT count(*)::int AS n FROM tier1.medicine_rcp WHERE cim_code = ${CIM}`,
    );
    expect((count as unknown as { n: number }[])[0].n).toBe(1);
  });

  it("a new upstream PDF supersedes the old; the current view is v2", async () => {
    const r2 = await ingestRcpForMedicine(
      CIM,
      "https://anm.ro/_/_RCP/RCP_" + CIM + "_2026-06-01.pdf",
      deps(GOOD_V2),
    );
    expect(r2).toMatchObject({ outcome: "ingested", sliceOk: true });

    // Exactly one current (non-superseded) row, and it is v2.
    const current = await db1.execute(sql`
      SELECT count(*)::int AS n FROM tier1.medicine_rcp
      WHERE cim_code = ${CIM} AND superseded_at IS NULL
    `);
    expect((current as unknown as { n: number }[])[0].n).toBe(1);

    const view = await queryCurrentRcp(CIM);
    expect(view!.section45).toContain("Versiunea 2");
    expect(view!.section45).not.toContain("Versiunea 1");
    expect(view!.rcpVersion).toBe("2026-06-01");
  });

  it("a malformed PDF sets slice_ok=false and the view returns no excerpt", async () => {
    const r3 = await ingestRcpForMedicine(
      CIM,
      "https://anm.ro/_/_RCP/RCP_" + CIM + "_2026-09-01.pdf",
      deps(MALFORMED),
    );
    expect(r3).toMatchObject({ outcome: "ingested", sliceOk: false });

    const view = await queryCurrentRcp(CIM);
    expect(view!.sliceOk).toBe(false);
    // Never a guessed excerpt — the UI shows only the official PDF link.
    expect(view!.section45).toBeNull();
    expect(view!.rcpUrl).toContain("2026-09-01");
  });
});
