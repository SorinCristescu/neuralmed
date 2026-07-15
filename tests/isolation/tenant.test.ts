import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext, type Tier2Tx } from "@/lib/db/session";

// FR-032 tenant + physician isolation (CI-blocking), exercised through the
// REAL access path: runWithPracticeContext -> SET LOCAL -> RLS policies on
// tier2.rls_canary. Practice A must never see practice B's rows; a
// physician's clinical rows are invisible to colleagues and assistants.

const RUN = randomUUID().slice(0, 8);

const practiceA = randomUUID();
const practiceB = randomUUID();
const drA1 = randomUUID(); // physician 1 in practice A
const drA2 = randomUUID(); // physician 2 in practice A

const ctx = (
  practiceId: string,
  memberId: string,
  role: "physician" | "assistant" | "admin" = "physician",
): PracticeContext =>
  role === "admin"
    ? { practiceId, memberId, isAdmin: true, clinicalRole: "none" }
    : { practiceId, memberId, isAdmin: false, clinicalRole: role };

async function rows(tx: Tier2Tx) {
  const result = await tx.execute(
    sql`select label from tier2.rls_canary where label like ${"iso-" + RUN + "%"} order by label`,
  );
  return (result as unknown as { label: string }[]).map((r) => r.label);
}

describe("tenant isolation via RLS (rls_canary)", () => {
  it("seeds rows under each practice's own context", async () => {
    await runWithPracticeContext(ctx(practiceA, drA1), async (tx) => {
      await tx.execute(sql`
        insert into tier2.rls_canary (practice_id, physician_id, label) values
          (${practiceA}, null, ${"iso-" + RUN + "-A-shared"}),
          (${practiceA}, ${drA1}, ${"iso-" + RUN + "-A-clinical-dr1"})
      `);
    });
    await runWithPracticeContext(ctx(practiceB, randomUUID()), async (tx) => {
      await tx.execute(sql`
        insert into tier2.rls_canary (practice_id, physician_id, label)
        values (${practiceB}, null, ${"iso-" + RUN + "-B-shared"})
      `);
    });
  });

  it("practice A context sees only practice A rows", async () => {
    const labels = await runWithPracticeContext(ctx(practiceA, drA1), rows);
    expect(labels).toEqual([
      `iso-${RUN}-A-clinical-dr1`,
      `iso-${RUN}-A-shared`,
    ]);
  });

  it("practice B context sees only practice B rows", async () => {
    const labels = await runWithPracticeContext(
      ctx(practiceB, randomUUID()),
      rows,
    );
    expect(labels).toEqual([`iso-${RUN}-B-shared`]);
  });

  it("a colleague physician cannot see another physician's clinical rows", async () => {
    const labels = await runWithPracticeContext(ctx(practiceA, drA2), rows);
    expect(labels).toEqual([`iso-${RUN}-A-shared`]);
  });

  it("an assistant sees practice-wide rows but no clinical rows", async () => {
    const labels = await runWithPracticeContext(
      ctx(practiceA, randomUUID(), "assistant"),
      rows,
    );
    expect(labels).toEqual([`iso-${RUN}-A-shared`]);
  });

  it("cross-practice INSERT is rejected by WITH CHECK", async () => {
    await expect(
      runWithPracticeContext(ctx(practiceA, drA1), async (tx) => {
        await tx.execute(sql`
          insert into tier2.rls_canary (practice_id, physician_id, label)
          values (${practiceB}, null, ${"iso-" + RUN + "-forged"})
        `);
      }),
    ).rejects.toThrow();
  });

  it("no context means no rows", async () => {
    // Direct query outside any practice context: policy resolves to NULL.
    const { db2 } = await import("@/lib/db/tier2/client");
    const result = await db2.execute(
      sql`select label from tier2.rls_canary where label like ${"iso-" + RUN + "%"}`,
    );
    expect(result).toHaveLength(0);
  });

  afterAll(async () => {
    await runWithPracticeContext(ctx(practiceA, drA1), async (tx) => {
      await tx.execute(
        sql`delete from tier2.rls_canary where label like ${"iso-" + RUN + "%"}`,
      );
    });
    await runWithPracticeContext(ctx(practiceB, randomUUID()), async (tx) => {
      await tx.execute(
        sql`delete from tier2.rls_canary where label like ${"iso-" + RUN + "%"}`,
      );
    });
  });
});
