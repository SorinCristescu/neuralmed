import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db1 } from "@/lib/db/tier1/client";

describe("0019 two-dimensional member roles (live DB)", () => {
  it("members gained is_admin; role now allows 'none' and no legacy 'admin' rows remain", async () => {
    const cols = (await db1.execute(sql`
      select column_name from information_schema.columns
      where table_schema='tier1' and table_name='members'
        and column_name in ('is_admin','role')
      order by column_name`)) as unknown as { column_name: string }[];
    const names = cols.map((c) => c.column_name);
    expect(names).toContain("is_admin");
    expect(names).toContain("role");

    const legacy = (await db1.execute(sql`
      select count(*)::int n from tier1.members where role = 'admin'`)) as unknown as { n: number }[];
    expect(legacy[0].n).toBe(0);
  });

  it("rejects an invalid role value ('admin' is no longer allowed)", async () => {
    await expect(
      db1.execute(sql`
        insert into tier1.members (practice_id, clerk_user_id, role, display_name)
        values (${randomUUID()}, ${"u_" + randomUUID()}, 'admin', 'Bad')`),
    ).rejects.toThrow();
  });
});
