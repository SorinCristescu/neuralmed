import { ConditionError } from "@/features/workflows/conditions";
import { ExpressionError } from "@/features/workflows/expr";
import { executionOrder, outputsOf, validateGraph } from "@/features/workflows/graph";
import { createNodeContext, NodeError, shapeOf, type NodeDef, type Pause } from "@/features/workflows/registry";
import { ERROR_PORT, type Item, type NodeResult, type WorkflowGraph } from "@/features/workflows/types";

// The workflow runner (docs/plans/automatizari.md, step 8). Walks the graph
// in execution order; every node runs inside one Inngest step, so a retry or
// a resumed run never repeats a node that already finished. Node outputs are
// persisted by the store, NOT returned through step state, which keeps big
// item lists clear of Inngest's payload limit: after each step the runner
// reads the output back.
//
// Pure apart from what it is handed (step, store, node lookup, clock), so
// the whole flow is unit-tested with fakes.

export type StepStatus = "succeeded" | "failed" | "skipped";

export type StepRecord = {
  runId: string;
  nodeId: string;
  status: StepStatus;
  /** Items received per input port (counts only; the items are upstream outputs). */
  input: Record<string, number>;
  output: NodeResult | null;
  itemCount: number;
  error: string | null;
  startedAt: Date;
  finishedAt: Date;
};

export type EngineStore = {
  saveStep(step: StepRecord): Promise<void>;
  loadOutput(runId: string, nodeId: string): Promise<NodeResult | null>;
  /** "waiting" while a flow-control node waits, "running" after. */
  setStatus?(runId: string, status: "waiting" | "running"): Promise<void>;
  /** Cancelled from Rulări while it waited: nothing after the wait runs. */
  isCancelled?(runId: string): Promise<boolean>;
};

type Summary = { status: StepStatus; error?: string; stop?: boolean };

/** Inngest's step tools, as far as the runner needs them. */
export type StepLike = {
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
  sleepUntil?(id: string, until: string): Promise<void>;
  /** Resolves with the matching event's data, or null on timeout. */
  waitForEvent?(id: string, opts: { event: string; if: string; timeout: string }): Promise<unknown>;
  /** Runs another workflow's run to its end and resolves with its result. */
  invoke?(id: string, data: { runId: string; workflowId: string }, timeout: string): Promise<unknown>;
};

/** Waits as the pause says; resolves with what the node resumes on. */
async function waitFor(step: StepLike, nodeId: string, pause: Pause): Promise<unknown> {
  const id = `node:${nodeId}:wait`;
  if (pause.kind === "sleep") {
    if (!step.sleepUntil) throw new Error("This runner cannot wait.");
    await step.sleepUntil(id, pause.until);
    return { wokeAt: pause.until };
  }
  if (pause.kind === "event") {
    if (!step.waitForEvent) throw new Error("This runner cannot wait for events.");
    // The value is an id we generated (a uuid): safe inside the expression.
    const value = pause.value.replace(/[^A-Za-z0-9-]/g, "");
    const event = await step.waitForEvent(id, {
      event: pause.event,
      if: `async.data.${pause.field} == '${value}'`,
      timeout: pause.timeout,
    });
    return event ? ((event as { data?: unknown }).data ?? event) : null;
  }
  if (!step.invoke) throw new Error("This runner cannot start other workflows.");
  try {
    return await step.invoke(id, { runId: pause.runId, workflowId: pause.workflowId }, pause.timeout);
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
}

export type RunInput = {
  id: string;
  workflowId: string;
  mode: "live" | "test";
  triggerData: Item;
};

export type RunResult = { status: "succeeded" } | { status: "failed"; error: string };

/** Largest output one node may produce (serialized). */
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

const isAuthorError = (e: unknown) =>
  e instanceof NodeError || e instanceof ExpressionError || e instanceof ConditionError;

export async function runGraph(args: {
  run: RunInput;
  graph: WorkflowGraph;
  step: StepLike;
  store: EngineStore;
  getDef: (type: string) => NodeDef<unknown> | undefined;
  /** Fixed for the whole run, so a replay sees the same $now. */
  now: () => Date;
}): Promise<RunResult> {
  const { run, graph, step, store, getDef } = args;
  const describe = (t: string) => {
    const d = getDef(t);
    return d ? shapeOf(d) : undefined;
  };

  const issues = validateGraph(graph, describe);
  if (issues.length) return { status: "failed", error: issues[0].message };

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const outputs = new Map<string, NodeResult>();
  const scopeNodes: Record<string, { json: Item; items: Item[] }> = {};

  for (const nodeId of executionOrder(graph, describe)) {
    const node = byId.get(nodeId)!;
    const def = getDef(node.type)!;
    const isTrigger = def.category === "trigger";

    const inputs: Record<string, Item[]> = {};
    for (const edge of graph.edges) {
      if (edge.to !== nodeId) continue;
      const items = outputs.get(edge.from)?.[edge.fromPort] ?? [];
      inputs[edge.toPort] = [...(inputs[edge.toPort] ?? []), ...items];
    }
    const items = isTrigger ? [] : Object.values(inputs).flat();
    const inputCounts = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.length]));

    // Flow control: prepare the wait in its own step, then wait between
    // steps. Test runs never wait.
    let resumed: unknown = undefined;
    if (def.pause && run.mode === "live" && (isTrigger || items.length > 0)) {
      const prepared = await step.run(`node:${nodeId}:pause`, async () => {
        const ctx = createNodeContext({
          mode: run.mode,
          runId: run.id,
          workflowId: run.workflowId,
          node,
          def,
          trigger: run.triggerData,
          nodes: scopeNodes,
          now: args.now(),
        });
        try {
          const pause = await def.pause!(ctx, items);
          if (pause) await store.setStatus?.(run.id, "waiting");
          return { pause, error: null as string | null };
        } catch (e) {
          if (!isAuthorError(e)) throw e;
          return { pause: null, error: e instanceof Error ? e.message : String(e) };
        }
      });
      if (prepared.error) {
        await step.run(`node:${nodeId}`, async () => {
          const at = args.now();
          await store.saveStep({
            runId: run.id,
            nodeId,
            status: "failed",
            input: inputCounts,
            output: null,
            itemCount: 0,
            error: prepared.error,
            startedAt: at,
            finishedAt: new Date(),
          });
          return { status: "failed" as const };
        });
        return { status: "failed", error: prepared.error };
      }
      if (prepared.pause) {
        resumed = await waitFor(step, nodeId, prepared.pause);
        const cancelled = await step.run(`node:${nodeId}:resume`, async () => {
          if (await store.isCancelled?.(run.id)) return true;
          await store.setStatus?.(run.id, "running");
          return false;
        });
        if (cancelled) return { status: "failed", error: "Rularea a fost anulată." };
      }
    }

    const summary = await step.run(`node:${nodeId}`, async (): Promise<Summary> => {
      const startedAt = args.now();
      const save = (status: StepStatus, output: NodeResult | null, error: string | null) =>
        store.saveStep({
          runId: run.id,
          nodeId,
          status,
          input: inputCounts,
          output,
          itemCount: output ? Object.values(output).reduce((n, list) => n + list.length, 0) : 0,
          error,
          startedAt,
          finishedAt: new Date(),
        });

      // Nothing arrived (an empty branch): the node does not run.
      if (!isTrigger && items.length === 0) {
        await save("skipped", {}, null);
        return { status: "skipped" };
      }

      const ctx = createNodeContext({
        mode: run.mode,
        runId: run.id,
        workflowId: run.workflowId,
        node,
        def,
        trigger: run.triggerData,
        nodes: scopeNodes,
        now: args.now(),
      });

      let output: NodeResult;
      try {
        output = await def.execute(ctx, items, inputs, resumed);
        if (JSON.stringify(output).length > MAX_OUTPUT_BYTES) {
          throw new NodeError(`„${node.name}”: prea multe date într-un singur pas. Adăugați un filtru sau o limită.`);
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (!isAuthorError(e)) {
          // Transient (network, database…): record it, then let Inngest retry.
          await save("failed", null, message);
          throw e;
        }
        const mode = node.onError ?? "stop";
        if (mode === "stop") {
          await save("failed", null, message);
          return { status: "failed", error: message, stop: true };
        }
        const ports = outputsOf(node, shapeOf(def));
        const handled: NodeResult = Object.fromEntries(ports.map((p) => [p, [] as Item[]]));
        if (mode === "continue") handled[ports[0]] = items;
        else handled[ERROR_PORT] = items.map((it) => ({ ...it, error: message }));
        await save("failed", handled, message);
        return { status: "failed", error: message };
      }

      await save("succeeded", output, null);
      return { status: "succeeded" };
    });

    if (summary.stop) return { status: "failed", error: summary.error ?? "Pas eșuat." };

    const output = (await store.loadOutput(run.id, nodeId)) ?? {};
    outputs.set(nodeId, output);
    const main = output.main ?? Object.values(output).find((l) => l.length) ?? [];
    scopeNodes[node.name] = { json: main[0] ?? {}, items: main };
  }

  return { status: "succeeded" };
}
