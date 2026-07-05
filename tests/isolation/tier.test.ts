import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAudit } from "@/lib/db/audit/client";
import { db1 } from "@/lib/db/tier1/client";
import { db2 } from "@/lib/db/tier2/client";

// FR-032 tier isolation (CI-blocking): each worker role reaches its own
// schema and is DENIED by Postgres on every other tier. The schema-
// permission check fires before table lookup, so referencing any relation
// in a forbidden schema must raise "permission denied for schema …".

function causeChain(err: unknown): string {
  let message = "";
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    message += ` ${e.message}`;
  }
  return message;
}

async function expectSchemaDenied(promise: Promise<unknown>, schema: string) {
  try {
    await promise;
    throw new Error(`expected permission denied for schema ${schema}`);
  } catch (err) {
    expect(causeChain(err)).toMatch(
      new RegExp(`permission denied for schema ${schema}`, "i"),
    );
  }
}

describe("tier isolation (structural GRANTs)", () => {
  it("each worker connects as its own role", async () => {
    const [t1] = await db1.execute(sql`select current_user as u`);
    const [t2] = await db2.execute(sql`select current_user as u`);
    const [au] = await dbAudit.execute(sql`select current_user as u`);
    expect((t1 as { u: string }).u).toBe("tier1_worker");
    expect((t2 as { u: string }).u).toBe("tier2_worker");
    expect((au as { u: string }).u).toBe("audit_writer");
  });

  it("tier1_worker cannot touch tier2", async () => {
    await expectSchemaDenied(
      db1.execute(sql`select * from tier2.rls_canary`),
      "tier2",
    );
  });

  it("tier1_worker cannot touch audit", async () => {
    await expectSchemaDenied(
      db1.execute(sql`select * from audit.access_log`),
      "audit",
    );
  });

  it("tier2_worker cannot touch tier1", async () => {
    await expectSchemaDenied(
      db2.execute(sql`select * from tier1.practices`),
      "tier1",
    );
  });

  it("tier2_worker cannot touch audit", async () => {
    await expectSchemaDenied(
      db2.execute(sql`select * from audit.access_log`),
      "audit",
    );
  });

  it("audit_writer cannot touch the tiers", async () => {
    await expectSchemaDenied(
      dbAudit.execute(sql`select * from tier1.practices`),
      "tier1",
    );
    await expectSchemaDenied(
      dbAudit.execute(sql`select * from tier2.rls_canary`),
      "tier2",
    );
  });

  it("audit_writer is INSERT-only on audit", async () => {
    await dbAudit.execute(sql`
      insert into audit.access_log (actor_clerk_id, practice_id, action)
      values ('ci_isolation', gen_random_uuid(), 'ci.check')
    `);
    try {
      await dbAudit.execute(
        sql`update audit.access_log set action='x' where actor_clerk_id='ci_isolation'`,
      );
      throw new Error("expected UPDATE to be denied");
    } catch (err) {
      expect(causeChain(err)).toMatch(/permission denied for table access_log/i);
    }
  });
});
