import { beforeEach, describe, expect, it, vi } from "vitest";

import { createNodeContext, NodeError, type NodeDef } from "@/features/workflows/registry";
import { parseWrite } from "@/features/workflows/writes";
import type { Item } from "@/features/workflows/types";

// Database writes (docs/plans/automatizari.md, step 17): a closed list of
// targets and fields, no deletes, simulated in test runs.

const applyWrite = vi.hoisted(() => vi.fn(async (i: { id: string | null }) => ({ id: i.id ?? "t" })));
vi.mock("@/features/workflows/server/writes", () => ({ applyWrite }));

const { dbInsertNode, dbUpdateNode } = await import("@/features/workflows/nodes/db-write");

const ID = "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f";

function run(def: NodeDef<unknown>, params: Record<string, unknown>, items: Item[], mode: "live" | "test" = "live") {
  const ctx = createNodeContext({
    mode,
    runId: "r1",
    workflowId: "w1",
    trigger: {},
    nodes: {},
    now: new Date("2026-10-21T08:00:00Z"),
    def,
    node: { id: "n", type: def.type, name: "Scrie", params, position: { x: 0, y: 0 } },
  });
  return def.execute(ctx, items, { main: items });
}

beforeEach(() => vi.clearAllMocks());

describe("parseWrite", () => {
  it("accepts the allowed fields with valid values", () => {
    expect(parseWrite("lista_cold", [{ name: "status", value: "contactat" }])).toEqual({ ok: true, values: { status: "contactat" } });
    expect(parseWrite("cereri_demo", [{ name: "status", value: "confirmed" }]).ok).toBe(true);
  });

  it("refuses unknown fields, bad values and empty writes, saying what is allowed", () => {
    const unknown = parseWrite("lista_cold", [{ name: "cui", value: "1" }]);
    expect(unknown).toMatchObject({ ok: false, message: expect.stringContaining("câmpuri nepermise: cui") });
    expect(parseWrite("lista_cold", [{ name: "status", value: "vandut" }]).ok).toBe(false);
    expect(parseWrite("activitate_campanii", [{ name: "kind", value: "nota" }]).ok).toBe(false);
  });
});

describe("Actualizează în baza de date", () => {
  it("writes each item's record through the platform functions", async () => {
    const out = await run(
      dbUpdateNode as NodeDef<unknown>,
      { target: "lista_cold", id: "{{ $json.id }}", fields: [{ name: "status", value: "contactat" }] },
      [{ id: ID }],
    );
    expect(applyWrite).toHaveBeenCalledWith({ workflowId: "w1", runId: "r1", target: "lista_cold", id: ID, values: { status: "contactat" } });
    expect(out.main[0].written).toEqual({ target: "lista_cold", id: ID, status: "contactat" });
  });

  it("stops on a field it may not write", async () => {
    await expect(
      run(dbUpdateNode as NodeDef<unknown>, { target: "cereri_demo", id: ID, fields: [{ name: "email", value: "x" }] }, [{}]),
    ).rejects.toBeInstanceOf(NodeError);
    expect(applyWrite).not.toHaveBeenCalled();
  });

  it("only simulates in a test run", async () => {
    const out = await run(
      dbUpdateNode as NodeDef<unknown>,
      { target: "cereri_demo", id: ID, fields: [{ name: "status", value: "done" }] },
      [{}],
      "test",
    );
    expect(applyWrite).not.toHaveBeenCalled();
    expect(out.main[0].written).toMatchObject({ simulated: true });
  });
});

describe("Adaugă în baza de date", () => {
  it("logs a campaign activity", async () => {
    await run(
      dbInsertNode as NodeDef<unknown>,
      {
        target: "activitate_campanii",
        fields: [
          { name: "targetId", value: ID },
          { name: "kind", value: "email" },
          { name: "summary", value: "E-mail de prezentare trimis" },
        ],
      },
      [{}],
    );
    expect(applyWrite).toHaveBeenCalledWith(
      expect.objectContaining({ target: "activitate_campanii", id: null, values: { targetId: ID, kind: "email", summary: "E-mail de prezentare trimis" } }),
    );
  });
});
