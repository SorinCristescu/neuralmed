import type { Edge, Node } from "@xyflow/react";

import type { GraphEdge, GraphNode, NodeResult, OnError, WorkflowGraph } from "@/features/workflows/types";

// Pure helpers for the canvas editor (step 10): WorkflowGraph ⇄ React Flow,
// auto-layout, the fields an expression can point at, copy/paste.

export type StepView = { status: string; itemCount: number; error: string | null };

export type FlowNodeData = {
  type: string;
  name: string;
  params: Record<string, unknown>;
  onError?: OnError;
  /** Last test/live run of this node, shown as a badge. */
  run?: StepView;
};

export type FlowNode = Node<FlowNodeData, "wf">;

export const edgeId = (e: GraphEdge) => `${e.from}:${e.fromPort}->${e.to}:${e.toPort}`;

export function toFlow(graph: WorkflowGraph): { nodes: FlowNode[]; edges: Edge[] } {
  return {
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      type: "wf",
      position: n.position,
      data: { type: n.type, name: n.name, params: n.params, ...(n.onError ? { onError: n.onError } : {}) },
    })),
    edges: graph.edges.map((e) => ({
      id: edgeId(e),
      source: e.from,
      sourceHandle: e.fromPort,
      target: e.to,
      targetHandle: e.toPort,
    })),
  };
}

export function fromFlow(nodes: FlowNode[], edges: Edge[]): WorkflowGraph {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.data.type,
      name: n.data.name,
      params: n.data.params,
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      ...(n.data.onError ? { onError: n.data.onError } : {}),
    })),
    edges: edges.map((e) => ({
      from: e.source,
      fromPort: e.sourceHandle ?? "main",
      to: e.target,
      toPort: e.targetHandle ?? "main",
    })),
  };
}

const COL = 300;
const ROW = 150;

/** Columns by longest distance from the trigger; siblings stacked. */
export function autoLayout(graph: WorkflowGraph, isTrigger: (type: string) => boolean): Record<string, { x: number; y: number }> {
  const depth = new Map<string, number>();
  const trigger = graph.nodes.find((n) => isTrigger(n.type));
  if (trigger) depth.set(trigger.id, 0);
  // Longest path: relax edges repeatedly (graphs are small and acyclic).
  for (let pass = 0; pass < graph.nodes.length; pass++) {
    let changed = false;
    for (const e of graph.edges) {
      const d = depth.get(e.from);
      if (d === undefined) continue;
      if ((depth.get(e.to) ?? -1) < d + 1) {
        depth.set(e.to, d + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const maxDepth = Math.max(0, ...depth.values());
  const rows = new Map<number, number>();
  const out: Record<string, { x: number; y: number }> = {};
  for (const n of graph.nodes) {
    // Unconnected nodes go one column past the end.
    const d = depth.get(n.id) ?? maxDepth + 1;
    const r = rows.get(d) ?? 0;
    rows.set(d, r + 1);
    out[n.id] = { x: 80 + d * COL, y: 120 + r * ROW };
  }
  return out;
}

export type ExpressionField = { label: string; node: string; expression: string };

/**
 * Fields the selected node can reference, from the last run's outputs: its
 * direct parents as {{ $json.x }}, every earlier node as $node["Name"].
 */
export function expressionFields(
  graph: WorkflowGraph,
  nodeId: string,
  outputs: Record<string, NodeResult | null | undefined>,
): ExpressionField[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const parents = graph.edges.filter((e) => e.to === nodeId);
  const seen = new Set<string>();
  const fields: ExpressionField[] = [];
  const firstItem = (id: string, port?: string) => {
    const out = outputs[id];
    if (!out) return undefined;
    const list = port ? out[port] : (out.main ?? Object.values(out).find((l) => l.length));
    return list?.[0];
  };
  const add = (f: ExpressionField) => {
    if (seen.has(f.expression)) return;
    seen.add(f.expression);
    fields.push(f);
  };

  for (const e of parents) {
    const parent = byId.get(e.from);
    const item = firstItem(e.from, e.fromPort);
    if (!parent || !item) continue;
    for (const key of Object.keys(item)) add({ label: key, node: parent.name, expression: `{{ $json.${key} }}` });
  }

  const ancestors = new Set<string>();
  const stack = parents.map((e) => e.from);
  while (stack.length) {
    const id = stack.pop()!;
    if (ancestors.has(id)) continue;
    ancestors.add(id);
    for (const e of graph.edges) if (e.to === id) stack.push(e.from);
  }
  for (const id of ancestors) {
    const node = byId.get(id);
    if (!node || parents.some((p) => p.from === id)) continue;
    const item = firstItem(id);
    if (!item) continue;
    for (const key of Object.keys(item)) {
      add({ label: key, node: node.name, expression: `{{ $node["${node.name}"].json.${key} }}` });
    }
  }
  return fields;
}

export function uniqueName(base: string, existing: string[]): string {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const name = `${base} ${i}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

export type Clipboard = { nodes: GraphNode[]; edges: GraphEdge[] };

/** Copies of the clipboard: new ids, unique names, shifted, inner edges only. */
export function pasteNodes(clip: Clipboard, existingNames: string[], newId: () => string): Clipboard {
  const ids = new Map<string, string>();
  const names = [...existingNames];
  const nodes = clip.nodes.map((n) => {
    const id = newId();
    ids.set(n.id, id);
    const name = uniqueName(n.name.replace(/ \d+$/, ""), names);
    names.push(name);
    return { ...n, id, name, position: { x: n.position.x + 40, y: n.position.y + 40 } };
  });
  const edges = clip.edges
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .map((e) => ({ ...e, from: ids.get(e.from)!, to: ids.get(e.to)! }));
  return { nodes, edges };
}
