import "server-only";

import { and, count, desc, eq, gte, inArray, max, sql } from "drizzle-orm";

import { validateGraph, type GraphIssue } from "@/features/workflows/graph";
import { createNodeContext } from "@/features/workflows/registry";
import { describeNode, getNode } from "@/features/workflows/nodes";
import { startRun } from "@/features/workflows/server/runs";
import { hashToken, webhookToken } from "@/features/workflows/server/webhooks";
import { parseGraph, type Item, type NodeResult, type WorkflowGraph } from "@/features/workflows/types";
import { db1 } from "@/lib/db/tier1/client";
import {
  workflowRuns,
  workflowRunSteps,
  workflows,
  workflowTriggers,
  workflowVersions,
} from "@/lib/db/tier1/schema";

// Automatizări data layer (step 9). No auth here: workflowActions.ts guards
// every entry point with the `workflows` capability.

export const STARTER_GRAPH: WorkflowGraph = {
  nodes: [{ id: "start", type: "trigger.manual", name: "Pornire manuală", params: {}, position: { x: 80, y: 160 } }],
  edges: [],
};

export async function listWorkflows() {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const rows = await db1
    .select({
      id: workflows.id,
      name: workflows.name,
      description: workflows.description,
      status: workflows.status,
      activeVersionId: workflows.activeVersionId,
      updatedAt: workflows.updatedAt,
    })
    .from(workflows)
    .orderBy(desc(workflows.updatedAt));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [stats, last, triggers] = await Promise.all([
    db1
      .select({
        workflowId: workflowRuns.workflowId,
        runs: count(),
        failures: sql<number>`count(*) filter (where ${workflowRuns.status} = 'failed')::int`,
      })
      .from(workflowRuns)
      .where(and(inArray(workflowRuns.workflowId, ids), gte(workflowRuns.createdAt, since), eq(workflowRuns.mode, "live")))
      .groupBy(workflowRuns.workflowId),
    db1
      .selectDistinctOn([workflowRuns.workflowId], {
        workflowId: workflowRuns.workflowId,
        status: workflowRuns.status,
        createdAt: workflowRuns.createdAt,
        mode: workflowRuns.mode,
      })
      .from(workflowRuns)
      .where(inArray(workflowRuns.workflowId, ids))
      .orderBy(workflowRuns.workflowId, desc(workflowRuns.createdAt)),
    db1
      .select({ workflowId: workflowTriggers.workflowId, kind: workflowTriggers.kind, config: workflowTriggers.config })
      .from(workflowTriggers)
      .where(inArray(workflowTriggers.workflowId, ids)),
  ]);
  return rows.map((r) => ({
    ...r,
    runs7d: Number(stats.find((s) => s.workflowId === r.id)?.runs ?? 0),
    failures7d: Number(stats.find((s) => s.workflowId === r.id)?.failures ?? 0),
    lastRun: last.find((l) => l.workflowId === r.id) ?? null,
    trigger: triggers.find((t) => t.workflowId === r.id) ?? null,
  }));
}

export async function getWorkflow(id: string) {
  const [row] = await db1.select().from(workflows).where(eq(workflows.id, id)).limit(1);
  if (!row) return null;
  return { ...row, draftGraph: parseGraph(row.draftGraph) };
}

export async function createWorkflow(actor: string, input: { name: string; description?: string }) {
  const [row] = await db1
    .insert(workflows)
    .values({
      name: input.name,
      description: input.description ?? null,
      draftGraph: STARTER_GRAPH,
      createdBy: actor,
      updatedBy: actor,
    })
    .returning({ id: workflows.id });
  return row.id;
}

/** Drafts may be incomplete: they are saved as-is, and the issues reported. */
export async function saveDraft(actor: string, id: string, graph: WorkflowGraph): Promise<GraphIssue[]> {
  await db1.update(workflows).set({ draftGraph: graph, updatedBy: actor }).where(eq(workflows.id, id));
  return validateGraph(graph, describeNode);
}

export async function renameWorkflow(actor: string, id: string, input: { name: string; description?: string }) {
  await db1
    .update(workflows)
    .set({ name: input.name, description: input.description ?? null, updatedBy: actor })
    .where(eq(workflows.id, id));
}

export type PublishResult = { ok: true; version: number } | { ok: false; issues: GraphIssue[] };

export async function publishWorkflow(actor: string, id: string): Promise<PublishResult> {
  const wf = await getWorkflow(id);
  if (!wf) return { ok: false, issues: [{ code: "no_trigger", message: "Workflow-ul nu există." }] };
  const graph = wf.draftGraph;
  const issues = validateGraph(graph, describeNode);
  if (issues.length) return { ok: false, issues };

  const now = new Date();
  const version = await db1.transaction(async (tx) => {
    const [{ last }] = await tx
      .select({ last: max(workflowVersions.version) })
      .from(workflowVersions)
      .where(eq(workflowVersions.workflowId, id));
    const next = Number(last ?? 0) + 1;
    const [v] = await tx
      .insert(workflowVersions)
      .values({ workflowId: id, version: next, graph, createdBy: actor })
      .returning({ id: workflowVersions.id });

    await tx.delete(workflowTriggers).where(eq(workflowTriggers.workflowId, id));
    for (const node of graph.nodes) {
      const def = getNode(node.type);
      if (!def?.trigger) continue;
      const extra = def.trigger.register?.(node.params, now) ?? {};
      await tx.insert(workflowTriggers).values({
        workflowId: id,
        versionId: v.id,
        kind: def.trigger.kind,
        config: { nodeId: node.id, ...(extra.config ?? {}) },
        nextRunAt: extra.nextRunAt ?? null,
        // The address is derived, so it survives every republish.
        webhookTokenHash: def.trigger.kind === "webhook" ? hashToken(webhookToken(id, node.id)) : null,
      });
    }
    await tx
      .update(workflows)
      .set({ activeVersionId: v.id, status: "active", updatedBy: actor })
      .where(eq(workflows.id, id));
    return next;
  });
  return { ok: true, version };
}

export async function setWorkflowStatus(actor: string, id: string, status: "active" | "paused"): Promise<boolean> {
  const wf = await getWorkflow(id);
  if (!wf || (status === "active" && !wf.activeVersionId)) return false;
  await db1.transaction(async (tx) => {
    await tx.update(workflows).set({ status, updatedBy: actor }).where(eq(workflows.id, id));
    await tx
      .update(workflowTriggers)
      .set({ enabled: status === "active" })
      .where(eq(workflowTriggers.workflowId, id));
  });
  return true;
}

// Deletes a workflow with its versions, triggers and run history (FK
// cascades). Refused while a run is running, waiting, or freshly queued:
// that run would lose its workflow mid-way. A run queued long ago never
// reached the job runner and blocks nothing.
const STALE_QUEUED_MS = 5 * 60_000;

export async function deleteWorkflow(id: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const staleBefore = new Date(Date.now() - STALE_QUEUED_MS).toISOString();
  const [busy] = await db1
    .select({ n: count() })
    .from(workflowRuns)
    .where(
      and(
        eq(workflowRuns.workflowId, id),
        sql`(${workflowRuns.status} in ('running', 'waiting') or (${workflowRuns.status} = 'queued' and ${workflowRuns.createdAt} > ${staleBefore}::timestamptz))`,
      ),
    );
  if (Number(busy?.n ?? 0) > 0) {
    return { ok: false, message: "Workflow-ul are o rulare în curs. Anulați-o din Rulări, apoi ștergeți." };
  }
  const deleted = await db1.delete(workflows).where(eq(workflows.id, id)).returning({ id: workflows.id });
  return deleted.length ? { ok: true } : { ok: false, message: "Workflow-ul nu există." };
}

export async function listVersions(id: string) {
  return db1
    .select({
      id: workflowVersions.id,
      version: workflowVersions.version,
      createdBy: workflowVersions.createdBy,
      createdAt: workflowVersions.createdAt,
    })
    .from(workflowVersions)
    .where(eq(workflowVersions.workflowId, id))
    .orderBy(desc(workflowVersions.version));
}

export async function restoreVersion(actor: string, id: string, versionId: string): Promise<boolean> {
  const [v] = await db1
    .select({ graph: workflowVersions.graph })
    .from(workflowVersions)
    .where(and(eq(workflowVersions.id, versionId), eq(workflowVersions.workflowId, id)))
    .limit(1);
  if (!v) return false;
  await db1.update(workflows).set({ draftGraph: v.graph, updatedBy: actor }).where(eq(workflows.id, id));
  return true;
}

/** Test data typed into the Manual trigger, when it is valid JSON. */
function sampleData(graph: WorkflowGraph): Item {
  const trigger = graph.nodes.find((n) => n.type === "trigger.manual");
  const raw = trigger?.params.sample;
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Item) : {};
  } catch {
    return {};
  }
}

export type RunNowResult = { ok: true; runId: string } | { ok: false; message: string; issues?: GraphIssue[] };

export async function runNow(actor: string, id: string, mode: "live" | "test"): Promise<RunNowResult> {
  const wf = await getWorkflow(id);
  if (!wf) return { ok: false, message: "Workflow-ul nu există." };
  if (mode === "test") {
    const issues = validateGraph(wf.draftGraph, describeNode);
    if (issues.length) return { ok: false, message: issues[0].message, issues };
    const runId = await startRun({
      workflowId: id,
      mode: "test",
      triggerKind: "manual",
      triggerData: sampleData(wf.draftGraph),
      startedBy: actor,
      source: { draftGraph: wf.draftGraph },
    });
    return { ok: true, runId };
  }
  if (!wf.activeVersionId) return { ok: false, message: "Publicați workflow-ul înainte de o rulare reală." };
  const [v] = await db1
    .select({ graph: workflowVersions.graph })
    .from(workflowVersions)
    .where(eq(workflowVersions.id, wf.activeVersionId))
    .limit(1);
  const runId = await startRun({
    workflowId: id,
    mode: "live",
    triggerKind: "manual",
    triggerData: sampleData(parseGraph(v.graph)),
    startedBy: actor,
    source: { versionId: wf.activeVersionId },
  });
  return { ok: true, runId };
}

export async function listRuns(filter: { workflowId?: string; status?: string; limit?: number }) {
  const where = [
    filter.workflowId ? eq(workflowRuns.workflowId, filter.workflowId) : undefined,
    filter.status ? eq(workflowRuns.status, filter.status) : undefined,
  ].filter((w) => w !== undefined);
  return db1
    .select({
      id: workflowRuns.id,
      workflowId: workflowRuns.workflowId,
      workflowName: workflows.name,
      mode: workflowRuns.mode,
      triggerKind: workflowRuns.triggerKind,
      status: workflowRuns.status,
      error: workflowRuns.error,
      createdAt: workflowRuns.createdAt,
      startedAt: workflowRuns.startedAt,
      finishedAt: workflowRuns.finishedAt,
    })
    .from(workflowRuns)
    .innerJoin(workflows, eq(workflows.id, workflowRuns.workflowId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(workflowRuns.createdAt))
    .limit(Math.min(filter.limit ?? 50, 200));
}

export async function getRun(runId: string) {
  const [run] = await db1.select().from(workflowRuns).where(eq(workflowRuns.id, runId)).limit(1);
  if (!run) return null;
  const steps = await db1
    .select()
    .from(workflowRunSteps)
    .where(eq(workflowRunSteps.runId, runId))
    .orderBy(workflowRunSteps.startedAt);
  return { run, steps };
}

export async function cancelRun(runId: string): Promise<boolean> {
  const rows = await db1
    .update(workflowRuns)
    .set({ status: "cancelled", finishedAt: new Date() })
    .where(and(eq(workflowRuns.id, runId), inArray(workflowRuns.status, ["queued", "running", "waiting"])))
    .returning({ id: workflowRuns.id });
  return rows.length > 0;
}

/**
 * "Testează nodul": run ONE node of the draft in test mode, right now, on
 * the items the editor hands over (usually the previous node's last output).
 * External and internal effects are simulated, as in every test run.
 */
export async function testNode(
  id: string,
  nodeId: string,
  items: Item[],
): Promise<{ ok: true; output: NodeResult } | { ok: false; message: string }> {
  const wf = await getWorkflow(id);
  const node = wf?.draftGraph.nodes.find((n) => n.id === nodeId);
  const def = node && getNode(node.type);
  if (!wf || !node || !def) return { ok: false, message: "Nodul nu există." };
  const ctx = createNodeContext({
    mode: "test",
    runId: "test-node",
    workflowId: id,
    node,
    def,
    trigger: sampleData(wf.draftGraph),
    nodes: {},
    now: new Date(),
  });
  try {
    const output = await def.execute(ctx, def.category === "trigger" ? [] : items, { main: items });
    return { ok: true, output };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** "Reîncearcă": a fresh run of the same graph with the same trigger data. */
export async function retryRun(actor: string, runId: string): Promise<RunNowResult> {
  const [old] = await db1.select().from(workflowRuns).where(eq(workflowRuns.id, runId)).limit(1);
  if (!old) return { ok: false, message: "Rularea nu există." };
  const newId = await startRun({
    workflowId: old.workflowId,
    mode: old.mode === "test" ? "test" : "live",
    triggerKind: old.triggerKind as "manual" | "schedule" | "event" | "webhook",
    triggerData: (old.triggerData ?? {}) as Item,
    startedBy: actor,
    source: old.versionId ? { versionId: old.versionId } : { draftGraph: parseGraph(old.draftGraph) },
  });
  return { ok: true, runId: newId };
}
