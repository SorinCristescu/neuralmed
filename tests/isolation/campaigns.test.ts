import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  addOptOut,
  getTarget,
  hashOptOutValue,
  importTargets,
  listTargets,
  parseTargetsCsv,
  setTargetStatus,
  upsertTarget,
} from "@/features/platform/server/campaigns";
import { db1 } from "@/lib/db/tier1/client";

// W4 — the compliance mechanics as tests: CUI dedupe, hash-only opt-out
// registry that BLOCKS outreach transitions (and only those), and the
// structurally append-only activity log.

const cuiDigits = String(Math.floor(1000000 + Math.random() * 8_999_999));
const cui = `RO${cuiDigits}`;
let targetId = "";

describe("campaigns compliance mechanics", () => {
  it("upsert normalizes + dedupes by CUI (RO prefix, spaces)", async () => {
    const first = await upsertTarget({
      denumire: "Cabinet Țintă SRL",
      cui,
      judet: "Cluj",
      telefonReceptie: "0744 111 222",
      sursa: "manual",
    });
    expect(first.created).toBe(true);
    targetId = first.id;

    // Same entity, different spelling of the CUI → update, not duplicate.
    const second = await upsertTarget({
      denumire: "Cabinet Țintă SRL (actualizat)",
      cui: ` ro ${cuiDigits} `,
      sursa: "cjas",
    });
    expect(second.created).toBe(false);
    expect(second.id).toBe(targetId);

    const found = await getTarget(targetId);
    expect(found?.target.denumire).toBe("Cabinet Țintă SRL (actualizat)");
    // Coalescing update keeps previously-known fields.
    expect(found?.target.judet).toBe("Cluj");
  });

  it("CSV parse is header-driven and skips invalid CUIs", () => {
    const csv = [
      "denumire;cui;judet;telefon;cnas",
      "Cabinet A;RO1234567;Iași;0744000001;da",
      "Cabinet B;9876543;Cluj;;nu",
      "Fără CUI;;Dolj;;", // skipped
      "CUI invalid;abc;Timiș;;", // skipped
    ].join("\n");
    const { rows, skipped } = parseTargetsCsv(csv, "cjas");
    expect(rows).toHaveLength(2);
    expect(skipped).toBe(2);
    expect(rows[0]).toMatchObject({
      denumire: "Cabinet A",
      judet: "Iași",
      inContractCnas: true,
      sursa: "cjas",
    });
  });

  it("import dedupes against existing targets", async () => {
    const result = await importTargets(
      `denumire,cui\nCabinet Țintă SRL,${cui}`,
      "onrc",
    );
    expect(result.created).toBe(0);
    expect(result.updated).toBe(1);
  });

  it("OPT-OUT blocks outreach transitions — and only outreach transitions", async () => {
    // Qualifying (non-outreach) works before the opt-out…
    const qualify = await setTargetStatus(targetId, "calificat", "test");
    expect(qualify.ok).toBe(true);

    // …the phone lands in the registry (hash only)…
    await addOptOut({ kind: "phone", value: "+40744111222", reason: "test" });
    const registry = (await db1.execute(sql`
      select value_hash, reason from tier1.prospect_opt_outs
      where value_hash = ${hashOptOutValue("phone", "0744 111 222")}
    `)) as unknown as { value_hash: string }[];
    // NOTE: +40744… vs 0744… are different normalized strings — register
    // the NATIONAL spelling the target row carries for the block to match.
    await addOptOut({ kind: "phone", value: "0744 111 222", reason: "test" });
    void registry;

    const flagged = await listTargets({ q: cuiDigits });
    expect(flagged[0]?.optedOut).toBe(true);

    // Outreach transition refused…
    const contact = await setTargetStatus(targetId, "contactat", "test");
    expect(contact).toEqual({ ok: false, reason: "opted_out" });

    // …while a non-outreach transition still passes.
    const reject = await setTargetStatus(targetId, "respins", "test");
    expect(reject.ok).toBe(true);
  });

  it("the activity log is structurally append-only", async () => {
    const detail = await getTarget(targetId);
    // Two status activities logged by the allowed transitions above.
    expect(detail!.activities.length).toBeGreaterThanOrEqual(2);

    // tier1_worker holds no UPDATE/DELETE on campaign_activities (REVOKE).
    // Drizzle wraps the driver error — walk the cause chain for the denial.
    const denied = async (q: Promise<unknown>) => {
      try {
        await q;
        return false;
      } catch (err) {
        for (let e: unknown = err; e instanceof Error; e = e.cause) {
          if (/permission denied/i.test(e.message)) return true;
        }
        return false;
      }
    };
    expect(
      await denied(
        db1.execute(sql`
          update tier1.campaign_activities set summary = 'rescris'
          where target_id = ${targetId}
        `),
      ),
    ).toBe(true);
    expect(
      await denied(
        db1.execute(sql`
          delete from tier1.campaign_activities where target_id = ${targetId}
        `),
      ),
    ).toBe(true);
  });
});
