import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { conditionsSchema, type Conditions } from "@/features/workflows/conditions";
import { buildWhere, SOURCES, getSource, rowToItem, DENYLIST } from "@/features/workflows/sources";

// Data sources for workflow nodes (docs/plans/automatizari.md, step 6).

const dialect = new PgDialect();
const render = (c: Conditions, source = "clienti") => {
  const where = buildWhere(getSource(source)!, c, new Date("2026-10-21T00:00:00Z"));
  return where ? dialect.sqlToQuery(where) : null;
};
const one = (column: string, op: string, value?: unknown): Conditions => ({
  combinator: "and",
  rules: [{ column, op, value } as never],
});

describe("sources", () => {
  it("never expose a denylisted or non-tier1 table", () => {
    for (const s of SOURCES) {
      const { schema, name } = getTableConfig(s.table);
      expect(schema, s.key).toBe("tier1");
      expect(DENYLIST, s.key).not.toContain(name);
    }
    expect(DENYLIST).toEqual(
      expect.arrayContaining(["invoices", "appointments", "intake_tokens", "platform_push_subscriptions"]),
    );
  });

  it("every source has labels, columns and a valid default sort", () => {
    for (const s of SOURCES) {
      expect(s.label.trim()).not.toBe("");
      expect(s.columns.length).toBeGreaterThan(0);
      expect(s.columns.map((c) => c.key)).toContain(s.defaultSort.key);
    }
  });

  it("hides patient portal accounts from Utilizatori", () => {
    const q = dialect.sqlToQuery(getSource("utilizatori")!.baseWhere!);
    expect(q.sql).toContain('"patient_ref" is null');
    expect(getSource("utilizatori")!.columns.map((c) => c.key)).not.toContain("patientRef");
  });
});

describe("buildWhere", () => {
  it("returns nothing without rules", () => {
    expect(render({ combinator: "and", rules: [] })).toBeNull();
  });

  it("maps operators to SQL with bound values", () => {
    expect(render(one("billingStatus", "eq", "past_due"))).toMatchObject({
      sql: '"tier1"."practices"."billing_status" = $1',
      params: ["past_due"],
    });
    expect(render(one("name", "contains", "50%_x"))?.params).toEqual(["%50\\%\\_x%"]);
    expect(render(one("name", "contains", "pop"))?.sql).toContain("ilike");
    expect(render(one("contactEmail", "empty"))?.sql).toContain("is null");
    expect(render(one("subscriptionTier", "in", ["starter", "premium"]))?.sql).toContain("in ($1, $2)");
    expect(render(one("cnasContracted", "is_true"))?.params).toEqual([true]);
  });

  it("supports relative dates", () => {
    const q = render(one("createdAt", "within_last_days", 7));
    expect(q?.sql).toContain(">=");
    expect(q?.params[0]).toBe("2026-10-14T00:00:00.000Z");
    expect(render(one("createdAt", "older_than_days", "30"))?.sql).toContain("<");
  });

  it("combines nested AND/OR groups", () => {
    const q = render({
      combinator: "and",
      rules: [
        { column: "billingStatus", op: "eq", value: "past_due" },
        {
          combinator: "or",
          rules: [
            { column: "city", op: "eq", value: "Cluj" },
            { column: "county", op: "eq", value: "Cluj" },
          ],
        },
      ],
    });
    expect(q?.sql).toMatch(/and \(.* or .*\)/);
  });

  it("refuses unknown columns and operators that do not fit the column", () => {
    expect(() => render(one("stripeCustomerId", "eq", "x"))).toThrow(/stripeCustomerId/);
    expect(() => render(one("cnasContracted", "contains", "x"))).toThrow();
    expect(() => render(one("createdAt", "within_last_days", "abc"))).toThrow();
  });

  it("validates the stored tree shape", () => {
    expect(conditionsSchema.safeParse({ combinator: "xor", rules: [] }).success).toBe(false);
    const deep = { combinator: "and", rules: [{ combinator: "and", rules: [{ combinator: "and", rules: [{ combinator: "and", rules: [] }] }] }] };
    expect(conditionsSchema.safeParse(deep).success).toBe(false);
  });
});

describe("rowToItem", () => {
  it("turns dates into ISO text so items stay plain JSON", () => {
    expect(rowToItem({ a: new Date("2026-01-02T03:04:05Z"), b: 1, c: null })).toEqual({
      a: "2026-01-02T03:04:05.000Z",
      b: 1,
      c: null,
    });
  });
});

describe("db.select node", () => {
  it("searches once by default, per item when asked, with expressions resolved", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    const calls: unknown[] = [];
    vi.doMock("@/features/workflows/sources/query", () => ({
      MAX_ROWS: 5000,
      selectRows: async (_s: unknown, opts: unknown) => {
        calls.push(opts);
        return [{ id: "p1" }];
      },
    }));
    const { dbSelect } = await import("@/features/workflows/nodes/db-select");
    const { createNodeContext } = await import("@/features/workflows/registry");
    const make = (perItem: boolean) =>
      createNodeContext({
        mode: "test",
        runId: "r",
        workflowId: "w",
        trigger: {},
        nodes: {},
        now: new Date(),
        def: dbSelect,
        node: {
          id: "n",
          type: "db.select",
          name: "Caută",
          position: { x: 0, y: 0 },
          params: {
            source: "clienti",
            perItem,
            conditions: { combinator: "and", rules: [{ column: "id", op: "eq", value: "{{ $json.practiceId }}" }] },
          },
        },
      });
    const items = [{ practiceId: "a" }, { practiceId: "b" }];

    expect((await dbSelect.execute(make(false), items, { main: items })).main).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0])).toContain('"value":"a"');

    calls.length = 0;
    expect((await dbSelect.execute(make(true), items, { main: items })).main).toHaveLength(2);
    expect(JSON.stringify(calls)).toContain('"value":"b"');
    vi.doUnmock("@/features/workflows/sources/query");
  });
});
