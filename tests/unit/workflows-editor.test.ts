import { describe, expect, it } from "vitest";

import {
  autoLayout,
  expressionFields,
  fromFlow,
  pasteNodes,
  toFlow,
  uniqueName,
} from "@/features/workflows/editor/flow";
import type { WorkflowGraph } from "@/features/workflows/types";

// Pure editor helpers (docs/plans/automatizari.md, step 10).

const g: WorkflowGraph = {
  nodes: [
    { id: "t", type: "trigger.manual", name: "Start", params: {}, position: { x: 0, y: 0 } },
    { id: "q", type: "db.select", name: "Clienți", params: { source: "clienti" }, position: { x: 300, y: 0 } },
    { id: "i", type: "if", name: "Dacă", params: {}, position: { x: 600, y: 0 }, onError: "continue" },
    { id: "m", type: "email", name: "Mail", params: {}, position: { x: 900, y: 0 } },
  ],
  edges: [
    { from: "t", fromPort: "main", to: "q", toPort: "main" },
    { from: "q", fromPort: "main", to: "i", toPort: "main" },
    { from: "i", fromPort: "true", to: "m", toPort: "main" },
  ],
};

describe("toFlow / fromFlow", () => {
  it("round-trips a graph", () => {
    const { nodes, edges } = toFlow(g);
    expect(nodes[2]).toMatchObject({ id: "i", type: "wf", position: { x: 600, y: 0 }, data: { type: "if", name: "Dacă", onError: "continue" } });
    expect(edges[2]).toMatchObject({ source: "i", sourceHandle: "true", target: "m", targetHandle: "main" });
    expect(fromFlow(nodes, edges)).toEqual(g);
  });
});

describe("autoLayout", () => {
  it("places nodes in columns by depth from the trigger", () => {
    const pos = autoLayout(g, (t) => t.startsWith("trigger."));
    expect(pos.t.x).toBeLessThan(pos.q.x);
    expect(pos.q.x).toBeLessThan(pos.i.x);
    expect(pos.i.x).toBeLessThan(pos.m.x);
  });

  it("stacks siblings vertically", () => {
    const two: WorkflowGraph = {
      ...g,
      nodes: [...g.nodes, { id: "m2", type: "email", name: "Mail 2", params: {}, position: { x: 0, y: 0 } }],
      edges: [...g.edges, { from: "i", fromPort: "false", to: "m2", toPort: "main" }],
    };
    const pos = autoLayout(two, (t) => t.startsWith("trigger."));
    expect(pos.m.x).toBe(pos.m2.x);
    expect(pos.m.y).not.toBe(pos.m2.y);
  });
});

describe("expressionFields", () => {
  it("offers the parent's fields as $json and earlier nodes by name", () => {
    const outputs = {
      q: { main: [{ name: "Pop", city: "Cluj" }] },
      i: { true: [{ name: "Pop", city: "Cluj", vip: true }], false: [] },
    };
    const fields = expressionFields(g, "m", outputs);
    expect(fields).toContainEqual({ label: "name", node: "Dacă", expression: "{{ $json.name }}" });
    expect(fields).toContainEqual({ label: "vip", node: "Dacă", expression: "{{ $json.vip }}" });
    expect(fields).toContainEqual({ label: "city", node: "Clienți", expression: '{{ $node["Clienți"].json.city }}' });
  });
});

describe("names and paste", () => {
  it("makes names unique", () => {
    expect(uniqueName("Filtru", ["Filtru", "Filtru 2"])).toBe("Filtru 3");
    expect(uniqueName("Mail", ["Start"])).toBe("Mail");
  });

  it("pastes copies with new ids, unique names and their inner edges", () => {
    const clip = { nodes: g.nodes.slice(1, 3), edges: [g.edges[1]] };
    const out = pasteNodes(clip, g.nodes.map((n) => n.name), () => Math.random().toString(36).slice(2));
    expect(out.nodes).toHaveLength(2);
    expect(out.nodes.map((n) => n.id)).not.toContain("q");
    expect(out.nodes.map((n) => n.name)).toEqual(["Clienți 2", "Dacă 2"]);
    expect(out.edges).toEqual([{ from: out.nodes[0].id, fromPort: "main", to: out.nodes[1].id, toPort: "main" }]);
    expect(out.nodes[0].position).toEqual({ x: 340, y: 40 });
  });
});
