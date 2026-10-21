import type { z } from "zod";

import { ExpressionError, resolveParams, type ExprScope } from "@/features/workflows/expr";
import type { NodeShape } from "@/features/workflows/graph";
import type { GraphNode, Item, NodeResult } from "@/features/workflows/types";

// The node registry (docs/plans/automatizari.md, step 5). Every capability of
// Automatizări is ONE node definition: its settings (a zod schema + form
// hints for the editor), its ports, how risky it is, and execute(). The
// runner and the editor know nothing about individual node types.

export type NodeCategory = "trigger" | "data" | "logic" | "ai" | "send";

export const CATEGORY_LABEL: Record<NodeCategory, string> = {
  trigger: "Declanșatoare",
  data: "Date",
  logic: "Logică",
  ai: "AI",
  send: "Trimite & conectează",
};

/**
 * none: reads only. internal: writes NeuralMed data. external: leaves the
 * platform (e-mail, Slack, HTTP…). Test runs simulate internal + external.
 */
export type SideEffect = "none" | "internal" | "external";

/** How the editor renders one setting. */
export type FieldHint = {
  key: string;
  label: string;
  kind:
    | "text"
    | "textarea"
    | "number"
    | "boolean"
    | "select"
    | "conditions"
    | "keyvalue"
    | "cron"
    | "source"
    | "list"
    /** Read-only: the webhook node's address and signing secret. */
    | "webhook";
  help?: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
  /** Accepts {{ expressions }}. */
  expression?: boolean;
  /**
   * Options computed in the editor: the chosen source's columns, the stored
   * connections of one type (Conexiuni), or the other published workflows.
   */
  optionsFrom?: "source-columns" | "credentials:http_header" | "credentials:slack_webhook" | "workflows";
};

export type NodeContext<P> = {
  mode: "live" | "test";
  runId: string;
  workflowId: string;
  node: GraphNode;
  /** Settings with expressions resolved against `item`, then validated. */
  params(item?: Item): P;
  /** Expression scope for an item (filters evaluate conditions with it). */
  scope(item?: Item): ExprScope;
  /** Leave the platform. Simulated in test runs. */
  external<T>(action: string, run: () => Promise<T>): Promise<T | Simulated>;
  /** Write NeuralMed data. Simulated in test runs. */
  write<T>(action: string, run: () => Promise<T>): Promise<T | Simulated>;
};

export type Simulated = { simulated: true; action: string };

export type NodeDef<P = Record<string, unknown>> = {
  type: string;
  label: string;
  category: NodeCategory;
  description: string;
  params: z.ZodType<P>;
  fields: FieldHint[];
  /** Settings that must be filled before the graph can be published. */
  required?: string[];
  inputs: readonly string[];
  outputs: NodeShape["outputs"];
  /** Display names for ports ("true" → "adevărat"); ids stay ASCII. */
  portLabels?: Record<string, string>;
  sideEffect: SideEffect;
  /** Trigger nodes only: what publishing this node registers. */
  trigger?: {
    kind: "manual" | "schedule" | "event" | "webhook";
    /** Extra trigger-row data (config jsonb, first schedule time…). */
    register?(params: Record<string, unknown>, now: Date): { config?: Record<string, unknown>; nextRunAt?: Date };
  };
  /**
   * Flow control (Așteaptă, Aprobare, Sub-workflow, step 15): what the run
   * waits for BEFORE execute(). It runs in its own Inngest step; the wait
   * itself happens between steps, so a run can wait for days without
   * holding anything. Live runs only: a test run goes straight to execute()
   * with `resumed` undefined.
   */
  pause?(ctx: NodeContext<P>, items: Item[]): Promise<Pause | null>;
  /**
   * items: everything that arrived, in input order. inputs: the same items
   * per input port, for nodes with several inputs (Îmbină). resumed: what a
   * pause() ended with — the event's data, the sub-run's result, or null
   * when it timed out.
   */
  execute(ctx: NodeContext<P>, items: Item[], inputs: Record<string, Item[]>, resumed?: unknown): Promise<NodeResult>;
};

/** What a flow-control node waits for (see NodeDef.pause). */
export type Pause =
  | { kind: "sleep"; until: string }
  | { kind: "event"; event: string; field: string; value: string; timeout: string }
  | { kind: "invoke"; runId: string; workflowId: string; timeout: string };

export function defineNode<P>(def: NodeDef<P>): NodeDef<P> {
  return def;
}

export function shapeOf(def: NodeDef<unknown>): NodeShape {
  return {
    trigger: def.category === "trigger",
    inputs: def.inputs,
    outputs: def.outputs,
    required: def.required,
  };
}

export type ContextInput<P> = {
  mode: "live" | "test";
  runId: string;
  workflowId: string;
  node: GraphNode;
  def: NodeDef<P>;
  trigger: Item;
  nodes: ExprScope["nodes"];
  now: Date;
};

export function createNodeContext<P>(input: ContextInput<P>): NodeContext<P> {
  const { mode, node, def } = input;
  const scope = (item: Item = {}): ExprScope => ({
    json: item,
    trigger: input.trigger,
    nodes: input.nodes,
    run: { id: input.runId, workflowId: input.workflowId },
    now: input.now,
  });
  const gate = async <T>(action: string, run: () => Promise<T>): Promise<T | Simulated> =>
    mode === "test" ? { simulated: true, action } : run();

  return {
    mode,
    runId: input.runId,
    workflowId: input.workflowId,
    node,
    scope,
    params(item) {
      let resolved: unknown;
      try {
        resolved = resolveParams(node.params, scope(item));
      } catch (e) {
        const msg = e instanceof ExpressionError ? e.message : String(e);
        throw new NodeSettingsError(`„${node.name}”: ${msg}`);
      }
      const parsed = def.params.safeParse(resolved);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const where = issue?.path.join(".") || "setări";
        throw new NodeSettingsError(`„${node.name}”: ${where} — ${issue?.message ?? "invalid"}.`);
      }
      return parsed.data;
    },
    external: gate,
    write: gate,
  };
}

/**
 * A failure the workflow's author can fix (bad setting, refused recipient…).
 * The runner records it and never retries it; any OTHER error is treated as
 * transient and retried by Inngest.
 */
export class NodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NodeError";
  }
}

export class NodeSettingsError extends NodeError {
  constructor(message: string) {
    super(message);
    this.name = "NodeSettingsError";
  }
}
