import { describe, expect, it } from "vitest";

import { runWithPracticeContext } from "@/lib/db/session";
import type { PracticeContext } from "@/lib/auth/context";

const ctx: PracticeContext = {
  practiceId: "11111111-1111-1111-1111-111111111111",
  memberId: "22222222-2222-2222-2222-222222222222",
  isAdmin: false,
  clinicalRole: "physician",
};

type FakeDb = Parameters<typeof runWithPracticeContext>[2];

// Fake drizzle db: records every statement executed inside the transaction
// callback, per transaction.
function makeFakeDb() {
  const transactions: string[][] = [];
  const fake = {
    async transaction<T>(cb: (tx: unknown) => Promise<T>): Promise<T> {
      const executed: string[] = [];
      transactions.push(executed);
      const tx = {
        async execute(query: unknown) {
          executed.push(JSON.stringify(query));
          return [];
        },
      };
      return cb(tx);
    },
  };
  // Structural stand-in for the drizzle client; only .transaction is used.
  const db = fake as unknown as NonNullable<FakeDb>;
  return { db, transactions };
}

describe("runWithPracticeContext", () => {
  it("emits the SET LOCAL quartet as the first statement of the transaction", async () => {
    const { db, transactions } = makeFakeDb();
    let sawContextBeforeWork = false;

    await runWithPracticeContext(
      ctx,
      async (tx) => {
        sawContextBeforeWork = transactions[0].length === 1;
        await (tx as { execute: (q: unknown) => Promise<unknown> }).execute(
          "select 1",
        );
        return null;
      },
      db,
    );

    expect(transactions).toHaveLength(1);
    const first = transactions[0][0];
    expect(first).toContain("app.practice_id");
    expect(first).toContain("app.member_id");
    expect(first).toContain("app.member_role");
    expect(first).toContain("app.is_admin");
    expect(first).toContain("set_config");
    expect(first).toContain(ctx.practiceId);
    expect(sawContextBeforeWork).toBe(true);
  });

  it("emits the quartet again for every new transaction", async () => {
    const { db, transactions } = makeFakeDb();
    for (let i = 0; i < 2; i++) {
      await runWithPracticeContext(ctx, async () => null, db);
    }
    expect(transactions).toHaveLength(2);
    for (const executed of transactions) {
      expect(executed[0]).toContain("set_config");
    }
  });

  it("propagates the callback's return value and errors", async () => {
    const { db } = makeFakeDb();
    const value = await runWithPracticeContext(ctx, async () => 42, db);
    expect(value).toBe(42);

    await expect(
      runWithPracticeContext(
        ctx,
        async () => {
          throw new Error("boom");
        },
        db,
      ),
    ).rejects.toThrow("boom");
  });
});
