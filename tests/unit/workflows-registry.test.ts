import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { NODES, describeNode, getNode } from "@/features/workflows/nodes";
import { createNodeContext, defineNode } from "@/features/workflows/registry";
import type { GraphNode } from "@/features/workflows/types";

// The node registry (docs/plans/automatizari.md, step 5).

describe("node registry", () => {
  it("every node is complete and consistent", () => {
    const types = new Set<string>();
    for (const n of NODES) {
      expect(types.has(n.type), `${n.type} registered twice`).toBe(false);
      types.add(n.type);
      expect(n.label.trim(), n.type).not.toBe("");
      expect(n.description.trim(), n.type).not.toBe("");
      if (n.category === "trigger") {
        expect(n.inputs, n.type).toEqual([]);
      } else {
        expect(n.inputs.length, n.type).toBeGreaterThan(0);
      }
      // Every form field maps to a real setting.
      const keys = Object.keys((n.params as unknown as z.ZodObject<z.ZodRawShape>).shape);
      // "webhook" fields only display the node's address; they hold no setting.
      for (const f of n.fields) if (f.kind !== "webhook") expect(keys, `${n.type}.${f.key}`).toContain(f.key);
      for (const r of n.required ?? []) expect(keys, `${n.type} required ${r}`).toContain(r);
    }
  });

  it("describes nodes for graph validation", () => {
    expect(describeNode("trigger.manual")?.trigger).toBe(true);
    expect(describeNode("nope")).toBeUndefined();
    expect(getNode("trigger.manual")?.label).toBe("Pornire manuală");
  });
});

describe("node context", () => {
  const node: GraphNode = {
    id: "n1",
    type: "x",
    name: "Trimite",
    params: { to: "{{ $json.email }}", count: "{{ $json.n }}" },
    position: { x: 0, y: 0 },
  };
  const def = defineNode({
    type: "x",
    label: "X",
    category: "send",
    description: "x",
    params: z.object({ to: z.string().email(), count: z.coerce.number() }),
    fields: [],
    inputs: ["main"],
    outputs: ["main"],
    sideEffect: "external",
    execute: async () => ({ main: [] }),
  });
  const base = {
    runId: "r",
    workflowId: "w",
    trigger: {},
    nodes: {},
    now: new Date("2026-10-21T07:00:00Z"),
  };

  it("resolves and validates settings per item", () => {
    const ctx = createNodeContext({ ...base, mode: "live", node, def });
    expect(ctx.params({ email: "a@b.ro", n: "4" })).toEqual({ to: "a@b.ro", count: 4 });
    expect(() => ctx.params({ email: "nu-e-email", n: 1 })).toThrow(/Trimite/);
  });

  it("external effects run live and are only simulated in test mode", async () => {
    const send = vi.fn(async () => ({ id: "m1" }));
    const live = createNodeContext({ ...base, mode: "live", node, def });
    expect(await live.external("e-mail către a@b.ro", send)).toEqual({ id: "m1" });
    expect(send).toHaveBeenCalledTimes(1);

    const test = createNodeContext({ ...base, mode: "test", node, def });
    expect(await test.external("e-mail către a@b.ro", send)).toEqual({
      simulated: true,
      action: "e-mail către a@b.ro",
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
