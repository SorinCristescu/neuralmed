import { describe, expect, it } from "vitest";

import { executionOrder, validateGraph, type NodeShape } from "@/features/workflows/graph";
import { parseGraph, type WorkflowGraph } from "@/features/workflows/types";

// Graph rules for Automatizări (docs/plans/automatizari.md, step 3).

const SHAPES: Record<string, NodeShape> = {
  "trigger.manual": { trigger: true, inputs: [], outputs: ["main"] },
  "trigger.schedule": { trigger: true, inputs: [], outputs: ["main"], required: ["cron"] },
  filter: { trigger: false, inputs: ["main"], outputs: ["main"] },
  if: { trigger: false, inputs: ["main"], outputs: ["true", "false"] },
  switch: {
    trigger: false,
    inputs: ["main"],
    outputs: (p) => ((p.cases as string[] | undefined) ?? []).map((_, i) => `case${i}`),
  },
  "notify-staff": { trigger: false, inputs: ["main"], outputs: ["main"], required: ["title"] },
};
const shape = (type: string) => SHAPES[type];

const node = (id: string, type: string, params: Record<string, unknown> = {}) => ({
  id,
  type,
  name: id,
  params,
  position: { x: 0, y: 0 },
});
const edge = (from: string, to: string, fromPort = "main") => ({ from, fromPort, to, toPort: "main" });

const linear: WorkflowGraph = {
  nodes: [node("t", "trigger.manual"), node("f", "filter"), node("n", "notify-staff", { title: "x" })],
  edges: [edge("t", "f"), edge("f", "n")],
};

describe("validateGraph", () => {
  it("accepts a linear graph", () => {
    expect(validateGraph(linear, shape)).toEqual([]);
  });

  it("needs exactly one trigger", () => {
    const none = { nodes: [node("f", "filter")], edges: [] };
    expect(validateGraph(none, shape).map((i) => i.code)).toContain("no_trigger");
    const two = { nodes: [node("a", "trigger.manual"), node("b", "trigger.manual")], edges: [] };
    expect(validateGraph(two, shape).map((i) => i.code)).toContain("many_triggers");
  });

  it("rejects cycles", () => {
    const g = {
      nodes: [node("t", "trigger.manual"), node("a", "filter"), node("b", "filter")],
      edges: [edge("t", "a"), edge("a", "b"), edge("b", "a")],
    };
    expect(validateGraph(g, shape).map((i) => i.code)).toContain("cycle");
  });

  it("rejects unknown node types, ports and dangling edges", () => {
    const g = {
      nodes: [node("t", "trigger.manual"), node("x", "nope"), node("i", "if")],
      edges: [edge("t", "i"), edge("i", "ghost", "true"), edge("i", "t", "maybe")],
    };
    const codes = validateGraph(g, shape).map((i) => i.code);
    expect(codes).toContain("unknown_type");
    expect(codes).toContain("dangling_edge");
    expect(codes).toContain("unknown_port");
  });

  it("derives ports from settings when a node declares them so", () => {
    const g = {
      nodes: [node("t", "trigger.manual"), node("s", "switch", { cases: ["a", "b"] }), node("f", "filter")],
      edges: [edge("t", "s"), edge("s", "f", "case1")],
    };
    expect(validateGraph(g, shape)).toEqual([]);
    const bad = { ...g, edges: [edge("t", "s"), edge("s", "f", "case2")] };
    expect(validateGraph(bad, shape).map((i) => i.code)).toContain("unknown_port");
  });

  it("rejects an edge into a trigger", () => {
    const g = { nodes: [node("t", "trigger.manual"), node("f", "filter")], edges: [edge("t", "f"), edge("f", "t")] };
    expect(validateGraph(g, shape).map((i) => i.code)).toContain("unknown_port");
  });

  it("rejects duplicate ids and names", () => {
    const g = { nodes: [node("t", "trigger.manual"), node("t", "filter")], edges: [] };
    expect(validateGraph(g, shape).map((i) => i.code)).toContain("duplicate_id");
    const n = { nodes: [node("t", "trigger.manual"), { ...node("f", "filter"), name: "t" }], edges: [] };
    expect(validateGraph(n, shape).map((i) => i.code)).toContain("duplicate_name");
  });

  it("flags missing required params, naming the node", () => {
    const g = { nodes: [node("t", "trigger.schedule"), node("n", "notify-staff", { title: "  " })], edges: [edge("t", "n")] };
    const issues = validateGraph(g, shape).filter((i) => i.code === "missing_param");
    expect(issues.map((i) => i.nodeId).sort()).toEqual(["n", "t"]);
  });
});

describe("executionOrder", () => {
  it("orders a branching graph after its parents, reachable nodes only", () => {
    const g: WorkflowGraph = {
      nodes: [
        node("t", "trigger.manual"),
        node("i", "if"),
        node("yes", "notify-staff", { title: "a" }),
        node("no", "filter"),
        node("orphan", "filter"),
      ],
      edges: [edge("t", "i"), edge("i", "yes", "true"), edge("i", "no", "false")],
    };
    expect(executionOrder(g, shape)).toEqual(["t", "i", "yes", "no"]);
  });

  it("runs a merge node after all its parents", () => {
    const g: WorkflowGraph = {
      nodes: [node("t", "trigger.manual"), node("m", "filter"), node("a", "filter"), node("b", "filter")],
      edges: [edge("t", "a"), edge("t", "b"), edge("a", "m"), edge("b", "m")],
    };
    const order = executionOrder(g, shape);
    expect(order.indexOf("m")).toBeGreaterThan(order.indexOf("a"));
    expect(order.indexOf("m")).toBeGreaterThan(order.indexOf("b"));
  });
});

describe("parseGraph", () => {
  it("parses stored jsonb and rejects junk", () => {
    expect(parseGraph(linear)).toEqual(linear);
    expect(() => parseGraph({ nodes: "x" })).toThrow();
  });
});
