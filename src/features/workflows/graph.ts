import { ERROR_PORT, type WorkflowGraph } from "@/features/workflows/types";

// Structural rules for a workflow graph (step 3). Pure: node types are
// described by the caller (the registry, in the app; a table, in tests), so
// this module never imports node code.

export type NodeShape = {
  trigger: boolean;
  inputs: readonly string[];
  /** Static ports, or ports derived from the node's settings (Comutator). */
  outputs: readonly string[] | ((params: Record<string, unknown>) => readonly string[]);
  /** Params that must be non-empty before the graph can run. */
  required?: readonly string[];
};

export type GraphIssueCode =
  | "no_trigger"
  | "many_triggers"
  | "unknown_type"
  | "duplicate_id"
  | "duplicate_name"
  | "dangling_edge"
  | "unknown_port"
  | "cycle"
  | "missing_param";

export type GraphIssue = { code: GraphIssueCode; message: string; nodeId?: string };

type Describe = (type: string) => NodeShape | undefined;

function blank(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
}

export function outputsOf(node: WorkflowGraph["nodes"][number], s: NodeShape): string[] {
  const ports = typeof s.outputs === "function" ? [...s.outputs(node.params)] : [...s.outputs];
  return node.onError === "error_port" ? [...ports, ERROR_PORT] : ports;
}

export function validateGraph(graph: WorkflowGraph, describe: Describe): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));

  const ids = new Set<string>();
  const names = new Set<string>();
  for (const n of graph.nodes) {
    if (ids.has(n.id)) issues.push({ code: "duplicate_id", message: `Id repetat: ${n.id}.`, nodeId: n.id });
    ids.add(n.id);
    const name = n.name.trim().toLowerCase();
    if (names.has(name)) issues.push({ code: "duplicate_name", message: `Două noduri se numesc „${n.name}”.`, nodeId: n.id });
    names.add(name);

    const s = describe(n.type);
    if (!s) {
      issues.push({ code: "unknown_type", message: `Tip de nod necunoscut: ${n.type}.`, nodeId: n.id });
      continue;
    }
    for (const p of s.required ?? []) {
      if (blank(n.params[p])) {
        issues.push({ code: "missing_param", message: `„${n.name}”: lipsește câmpul ${p}.`, nodeId: n.id });
      }
    }
  }

  const triggers = graph.nodes.filter((n) => describe(n.type)?.trigger);
  if (triggers.length === 0) issues.push({ code: "no_trigger", message: "Workflow-ul are nevoie de un declanșator." });
  if (triggers.length > 1) issues.push({ code: "many_triggers", message: "Un workflow are un singur declanșator." });

  for (const e of graph.edges) {
    const from = byId.get(e.from);
    const to = byId.get(e.to);
    if (!from || !to) {
      issues.push({ code: "dangling_edge", message: "O legătură duce către un nod care nu mai există." });
      continue;
    }
    const fs = describe(from.type);
    const ts = describe(to.type);
    if (!fs || !ts) continue; // already reported as unknown_type
    if (!outputsOf(from, fs).includes(e.fromPort) || !ts.inputs.includes(e.toPort)) {
      issues.push({ code: "unknown_port", message: `Legătură invalidă între „${from.name}” și „${to.name}”.`, nodeId: to.id });
    }
  }

  if (hasCycle(graph)) issues.push({ code: "cycle", message: "Legăturile formează un cerc; un workflow merge doar înainte." });
  return issues;
}

function hasCycle(graph: WorkflowGraph): boolean {
  const next = adjacency(graph);
  const state = new Map<string, 1 | 2>(); // 1 = on the stack, 2 = done
  const visit = (id: string): boolean => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    for (const to of next.get(id) ?? []) if (visit(to)) return true;
    state.set(id, 2);
    return false;
  };
  return graph.nodes.some((n) => visit(n.id));
}

function adjacency(graph: WorkflowGraph): Map<string, string[]> {
  const next = new Map<string, string[]>();
  for (const e of graph.edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
  return next;
}

/**
 * The order the runner executes nodes in: topological, starting from the
 * trigger, reachable nodes only. Ties keep the order nodes appear in the
 * graph, so the same graph always runs the same way. Assumes a valid graph.
 */
export function executionOrder(graph: WorkflowGraph, describe: Describe): string[] {
  const trigger = graph.nodes.find((n) => describe(n.type)?.trigger);
  if (!trigger) return [];
  const next = adjacency(graph);

  const reachable = new Set<string>([trigger.id]);
  const queue = [trigger.id];
  while (queue.length) {
    for (const to of next.get(queue.shift()!) ?? []) {
      if (!reachable.has(to)) {
        reachable.add(to);
        queue.push(to);
      }
    }
  }

  const indegree = new Map<string, number>();
  for (const e of graph.edges) {
    if (reachable.has(e.from) && reachable.has(e.to)) {
      indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
    }
  }
  const rank = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const ready = [trigger.id];
  const order: string[] = [];
  while (ready.length) {
    ready.sort((a, b) => rank.get(a)! - rank.get(b)!);
    const id = ready.shift()!;
    order.push(id);
    for (const to of next.get(id) ?? []) {
      if (!reachable.has(to)) continue;
      const left = (indegree.get(to) ?? 0) - 1;
      indegree.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  return order;
}
