import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// Demo cabinet, end to end in DEMO_MODE (docs/plans/cabinet-demo.md):
//   - a cabinet is created and seeded once, then reused
//   - "Resetează acum" retires it; the next visit builds a fresh one
//   - CNAS calls are answered by the simulator, no clinic program involved
//   - the nightly reset wipes practice data and keeps the reference data
//
// ⚠️ The last test TRUNCATEs every practice table of the test database. Run
// this file against a throwaway database only.

let ensureDemoCabinet: typeof import("@/lib/demo/cabinet").ensureDemoCabinet;
let retireDemoCabinet: typeof import("@/lib/demo/cabinet").retireDemoCabinet;
const owner = { key: `org:test_${randomUUID().slice(0, 8)}`, label: "Cabinet Test · Demo" };

beforeAll(async () => {
  vi.stubEnv("DEMO_MODE", "1");
  vi.stubEnv("PROD_SUPABASE_REFS", "tckhftermzbfttpnyxhx");
  ({ ensureDemoCabinet, retireDemoCabinet } = await import("@/lib/demo/cabinet"));
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("demo cabinet lifecycle", () => {
  let practiceId = "";

  it("creates and seeds a cabinet on first visit, premium and CNAS-ready", async () => {
    const t0 = Date.now();
    const first = await ensureDemoCabinet(owner);
    practiceId = first.practiceId;
    expect(Object.keys(first.personas).sort()).toEqual(["admin", "assistant", "doctor", "owner", "reception"]);
    const [p] = await db1.select().from(practices).where(eq(practices.id, practiceId));
    expect(p).toMatchObject({
      demoOwner: owner.key,
      subscriptionTier: "premium",
      billingStatus: "active",
      cnasContracted: true,
    });
    expect(p.demoSeededAt).not.toBeNull();
    expect(Date.now() - t0).toBeLessThan(15_000);
  });

  it("reuses the seeded cabinet on the next visit", async () => {
    const again = await ensureDemoCabinet(owner);
    expect(again.practiceId).toBe(practiceId);
    const [{ n }] = (await db1.execute(sql`
      select count(*)::int as n from tier1.practices where demo_owner = ${owner.key}
    `)) as unknown as { n: number }[];
    expect(n).toBe(1);
  });

  it("answers CNAS through the simulator, with no clinic program", async () => {
    const { startInsuranceCheckForContext, getSubmissionForContext } = await import(
      "@/features/cnas/server/calls"
    );
    const { personas } = await ensureDemoCabinet(owner);
    const ctx: PracticeContext = {
      practiceId,
      memberId: personas.owner,
      isAdmin: true,
      clinicalRole: "physician",
    };
    const patients = (await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        select id, cnp from tier2.patients
         where created_by_practice_id = ${practiceId} and cnp is not null
         order by full_name limit 40
      `),
    )) as unknown as { id: string; cnp: string }[];
    const insured = patients.find((p) => Number(p.cnp.at(-1)) % 2 === 0 && !p.cnp.endsWith("0"));
    const notInsured = patients.find((p) => Number(p.cnp.at(-1)) % 2 === 1);
    expect(insured && notInsured).toBeTruthy();

    for (const [patient, status] of [
      [insured!, "insured"],
      [notInsured!, "not_insured"],
    ] as const) {
      const started = await startInsuranceCheckForContext(ctx, { patientId: patient.id });
      expect(started).toMatchObject({ ok: true, delivered: true });
      if (!started.ok) return;
      const view = await getSubmissionForContext(ctx, started.submissionId);
      expect(view).toMatchObject({ status: "answered", result: { ok: true, status } });
    }
  });

  it("\"Resetează acum\" builds a fresh cabinet for the same owner", async () => {
    await retireDemoCabinet(practiceId, owner.key);
    const fresh = await ensureDemoCabinet(owner);
    expect(fresh.practiceId).not.toBe(practiceId);
  });

  it("the nightly reset wipes practice data and keeps reference data", async () => {
    const { resetDemoDatabase } = await import("@/lib/demo/reset");
    const [{ icd }] = (await db1.execute(sql`select count(*)::int as icd from tier1.icd10_codes`)) as unknown as {
      icd: number;
    }[];
    const report = await resetDemoDatabase();
    expect(report.recentOwners.map((o) => o.key)).toContain(owner.key);
    expect(report.truncated).toContain("tier2.notes");
    expect(report.truncated).not.toContain("tier1.icd10_codes");
    const [after] = (await db1.execute(sql`
      select (select count(*)::int from tier1.practices) as practices,
             (select count(*)::int from tier1.icd10_codes) as icd
    `)) as unknown as { practices: number; icd: number }[];
    expect(after).toEqual({ practices: 0, icd });
    // And the cabinet comes back on the next visit.
    const rebuilt = await ensureDemoCabinet(owner);
    expect(rebuilt.practiceId).toBeTruthy();
  });
});
