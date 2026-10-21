import { runGraph } from "@/features/workflows/engine";
import { getNode } from "@/features/workflows/nodes";
import {
  dbStore,
  finishRun,
  loadRun,
  markStarted,
  RUN_REQUESTED,
} from "@/features/workflows/server/runs";

import { inngest } from "./client";

// Automatizări runner (docs/plans/automatizari.md, step 8): one generic
// function executes every workflow. Each node is its own step (see
// engine.ts), so retries and resumes never repeat a finished node.
export const runWorkflow = inngest.createFunction(
  {
    id: "run-workflow",
    retries: 2,
    // One run at a time per workflow: a slow run never overlaps the next
    // scheduled one. Other workflows still run in parallel.
    concurrency: [{ key: "event.data.workflowId", limit: 1 }],
    triggers: [{ event: RUN_REQUESTED }],
    onFailure: async ({ event, error }) => {
      const runId = (event.data as { event?: { data?: { runId?: string } } }).event?.data?.runId;
      if (runId) await finishRun(runId, { status: "failed", error: error.message });
    },
  },
  async ({ event, step }) => {
    const runId = String(event.data.runId);
    const started = await step.run("start", () => markStarted(runId));
    if (started.cancelled) return { status: "cancelled" };

    const loaded = await loadRun(runId);
    if (!loaded) return { status: "missing" };

    const result = await runGraph({
      run: loaded.run,
      graph: loaded.graph,
      step: {
        // Inngest returns step results as JSON; everything the runner keeps
        // across steps is JSON-safe by construction.
        run: (id, fn) => step.run(id, fn) as never,
        sleepUntil: async (id, until) => {
          await step.sleepUntil(id, until);
        },
        waitForEvent: (id, opts) => step.waitForEvent(id, opts),
        // Sub-workflow: the child run executes as its own invocation of
        // this same function, and the parent resumes with its result.
        invoke: (id, data, timeout) => step.invoke(id, { function: runWorkflow, data, timeout }),
      },
      store: dbStore,
      getDef: getNode,
      now: () => new Date(started.startedAt),
    });
    await step.run("finish", () => finishRun(runId, result));
    return result;
  },
);
