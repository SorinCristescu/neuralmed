import { z } from "zod";

// The workflow graph (docs/plans/automatizari.md, step 3). Stored as jsonb on
// tier1.workflows.draft_graph and tier1.workflow_versions.graph, and always
// re-parsed on read: the database is not trusted to hold a valid graph.

export type Item = Record<string, unknown>;

/** A node's output: items per output port, e.g. { main: [...] } or { true, false }. */
export type NodeResult = Record<string, Item[]>;

export const ON_ERROR = ["stop", "continue", "error_port"] as const;
export type OnError = (typeof ON_ERROR)[number];

const nodeSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  params: z.record(z.string(), z.unknown()).default({}),
  position: z.object({ x: z.number(), y: z.number() }),
  onError: z.enum(ON_ERROR).optional(),
});

const edgeSchema = z.object({
  from: z.string().min(1),
  fromPort: z.string().min(1),
  to: z.string().min(1),
  toPort: z.string().min(1),
});

export const graphSchema = z.object({
  nodes: z.array(nodeSchema).max(200),
  edges: z.array(edgeSchema).max(400),
});

export type GraphNode = z.infer<typeof nodeSchema>;
export type GraphEdge = z.infer<typeof edgeSchema>;
export type WorkflowGraph = z.infer<typeof graphSchema>;

export function parseGraph(value: unknown): WorkflowGraph {
  return graphSchema.parse(value);
}

/** The error port every node gains when its onError is "error_port". */
export const ERROR_PORT = "error";
