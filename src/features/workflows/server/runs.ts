import "server-only";

import { and, eq, sql } from "drizzle-orm";

import type { EngineStore, RunResult } from "@/features/workflows/engine";
import { parseGraph, type Item, type NodeResult, type WorkflowGraph } from "@/features/workflows/types";
import { inngest } from "@/inngest/client";
import { db1 } from "@/lib/db/tier1/client";
import { workflowRuns, workflowRunSteps, workflowVersions } from "@/lib/db/tier1/schema";

// Runs and their steps in tier1 (step 8). The Inngest event carries IDs only
// (repo rule); everything else is read back from here.

export const RUN_REQUESTED = "workflow/run.requested";

export type TriggerKind = "manual" | "schedule" | "event" | "webhook" | "workflow";

export async function startRun(input: {
  workflowId: string;
  mode: "live" | "test";
  triggerKind: TriggerKind;
  triggerData?: Item;
  startedBy?: string;
  /** A published version, or the draft graph for a test run. */
  source: { versionId: string } | { draftGraph: WorkflowGraph };
  /** The run that started this one (Lot, Sub-workflow). */
  parentRunId?: string;
  /** false: create the run row only; the caller starts it (step.invoke). */
  enqueue?: boolean;
}): Promise<string> {
  const [row] = await db1
    .insert(workflowRuns)
    .values({
      workflowId: input.workflowId,
      mode: input.mode,
      triggerKind: input.triggerKind,
      triggerData: input.triggerData ?? {},
      startedBy: input.startedBy ?? null,
      parentRunId: input.parentRunId ?? null,
      ...("versionId" in input.source
        ? { versionId: input.source.versionId }
        : { draftGraph: input.source.draftGraph }),
    })
    .returning({ id: workflowRuns.id });
  if (input.enqueue === false) return row.id;
  try {
    await inngest.send({ name: RUN_REQUESTED, data: { runId: row.id, workflowId: input.workflowId } });
  } catch (err) {
    // The run never reached the job runner: say so on the run, not just in
    // the server log, and let the caller show it.
    await db1
      .update(workflowRuns)
      .set({ status: "failed", error: "Rularea nu a pornit: serviciul de execuție nu a răspuns.", finishedAt: new Date() })
      .where(eq(workflowRuns.id, row.id));
    throw new RunNotStartedError(err);
  }
  return row.id;
}

/** inngest.send failed: the run row exists, marked failed. */
export class RunNotStartedError extends Error {
  constructor(cause: unknown) {
    super("Workflow run could not be queued", { cause });
    this.name = "RunNotStartedError";
  }
}

export type LoadedRun = {
  run: { id: string; workflowId: string; mode: "live" | "test"; triggerData: Item };
  graph: WorkflowGraph;
  status: string;
};

export async function loadRun(runId: string): Promise<LoadedRun | null> {
  const [row] = await db1
    .select({
      id: workflowRuns.id,
      workflowId: workflowRuns.workflowId,
      mode: workflowRuns.mode,
      triggerData: workflowRuns.triggerData,
      status: workflowRuns.status,
      draftGraph: workflowRuns.draftGraph,
      versionGraph: workflowVersions.graph,
    })
    .from(workflowRuns)
    .leftJoin(workflowVersions, eq(workflowVersions.id, workflowRuns.versionId))
    .where(eq(workflowRuns.id, runId))
    .limit(1);
  if (!row) return null;
  return {
    run: {
      id: row.id,
      workflowId: row.workflowId,
      mode: row.mode === "test" ? "test" : "live",
      triggerData: (row.triggerData ?? {}) as Item,
    },
    graph: parseGraph(row.versionGraph ?? row.draftGraph),
    status: row.status,
  };
}

/** Marks the run started (once) and returns its start time, the run's $now. */
export async function markStarted(runId: string): Promise<{ startedAt: string; cancelled: boolean }> {
  const [row] = await db1
    .update(workflowRuns)
    .set({
      status: sql`case when ${workflowRuns.status} = 'cancelled' then 'cancelled' else 'running' end`,
      startedAt: sql`coalesce(${workflowRuns.startedAt}, now())`,
    })
    .where(eq(workflowRuns.id, runId))
    .returning({ startedAt: workflowRuns.startedAt, status: workflowRuns.status });
  return {
    startedAt: (row?.startedAt ?? new Date()).toISOString(),
    cancelled: row?.status === "cancelled",
  };
}

export async function finishRun(runId: string, result: RunResult): Promise<void> {
  await db1
    .update(workflowRuns)
    .set({
      status: result.status,
      error: result.status === "failed" ? result.error.slice(0, 2000) : null,
      finishedAt: new Date(),
    })
    // A cancelled run stays cancelled.
    .where(and(eq(workflowRuns.id, runId), sql`${workflowRuns.status} <> 'cancelled'`));
}

export const dbStore: EngineStore = {
  async setStatus(runId, status) {
    await db1
      .update(workflowRuns)
      .set({ status })
      .where(and(eq(workflowRuns.id, runId), sql`${workflowRuns.status} in ('running', 'waiting')`));
  },
  async isCancelled(runId) {
    const [row] = await db1.select({ status: workflowRuns.status }).from(workflowRuns).where(eq(workflowRuns.id, runId)).limit(1);
    return row?.status === "cancelled";
  },
  async saveStep(s) {
    const values = {
      runId: s.runId,
      nodeId: s.nodeId,
      status: s.status,
      input: s.input,
      output: s.output,
      itemCount: s.itemCount,
      error: s.error,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
    };
    await db1
      .insert(workflowRunSteps)
      .values(values)
      .onConflictDoUpdate({
        target: [workflowRunSteps.runId, workflowRunSteps.nodeId],
        set: { ...values, attempt: sql`${workflowRunSteps.attempt} + 1` },
      });
  },
  async loadOutput(runId, nodeId) {
    const [row] = await db1
      .select({ output: workflowRunSteps.output })
      .from(workflowRunSteps)
      .where(and(eq(workflowRunSteps.runId, runId), eq(workflowRunSteps.nodeId, nodeId)))
      .limit(1);
    return (row?.output ?? null) as NodeResult | null;
  },
};
