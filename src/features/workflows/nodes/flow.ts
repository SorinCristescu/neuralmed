import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { notifyPlatformStaff } from "@/features/platform/server/staffNotify";
import { defineNode, NodeError, type Pause } from "@/features/workflows/registry";
import { APPROVAL_DECIDED, expireApproval, openApproval } from "@/features/workflows/server/approvals";
import { startRun } from "@/features/workflows/server/runs";
import type { Item } from "@/features/workflows/types";
import { db1 } from "@/lib/db/tier1/client";
import { workflowRuns, workflows } from "@/lib/db/tier1/schema";

// Flow control (docs/plans/automatizari.md, step 15). Each node declares
// what the run waits for (pause); the engine waits between Inngest steps and
// then calls execute with what the wait ended on. Test runs never wait.

const MINUTE = 60_000;
const MAX_WAIT_DAYS = 30;
const UNIT_MS = { minutes: MINUTE, hours: 60 * MINUTE, days: 24 * 60 * MINUTE } as const;

// ── Așteaptă ─────────────────────────────────────────────────────────────

export const waitNode = defineNode({
  type: "wait",
  label: "Așteaptă",
  category: "logic",
  description: `Pune rularea pe pauză o perioadă sau până la o dată (cel mult ${MAX_WAIT_DAYS} de zile), apoi continuă.`,
  params: z.object({
    mode: z.enum(["duration", "until"]).default("duration"),
    amount: z.coerce.number().int().min(1).max(10_000).default(1),
    unit: z.enum(["minutes", "hours", "days"]).default("days"),
    until: z.string().trim().max(60).optional(),
  }),
  fields: [
    {
      key: "mode",
      label: "Cât",
      kind: "select",
      options: [
        { value: "duration", label: "O perioadă" },
        { value: "until", label: "Până la o dată" },
      ],
    },
    { key: "amount", label: "Durata", kind: "number" },
    {
      key: "unit",
      label: "Unitate",
      kind: "select",
      options: [
        { value: "minutes", label: "minute" },
        { value: "hours", label: "ore" },
        { value: "days", label: "zile" },
      ],
    },
    { key: "until", label: "Data (pentru „Până la o dată”)", kind: "text", expression: true, placeholder: "{{ addDays($now, 3) }}" },
  ],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "none",
  async pause(ctx, items): Promise<Pause | null> {
    const p = ctx.params(items[0]);
    const now = ctx.scope().now.getTime();
    let until: number;
    if (p.mode === "until") {
      until = new Date(p.until ?? "").getTime();
      if (Number.isNaN(until)) throw new NodeError(`„${ctx.node.name}”: data „${p.until ?? ""}” nu este validă.`);
    } else {
      until = now + p.amount * UNIT_MS[p.unit];
    }
    if (until - now > MAX_WAIT_DAYS * UNIT_MS.days) {
      throw new NodeError(`„${ctx.node.name}”: cel mult ${MAX_WAIT_DAYS} de zile de așteptare.`);
    }
    return until > now ? { kind: "sleep", until: new Date(until).toISOString() } : null;
  },
  async execute(_ctx, items) {
    return { main: items };
  },
});

// ── Aprobare ─────────────────────────────────────────────────────────────

type ApprovalOutcome = { decision?: "approved" | "rejected"; message?: string | null; decidedBy?: string } | null;

export const approvalNode = defineNode({
  type: "approval",
  label: "Aprobare",
  category: "logic",
  description:
    "Oprește rularea până când cineva din echipă aprobă sau respinge în Automatizări → Aprobări. Echipa primește o notificare.",
  params: z.object({
    title: z.string().trim().min(1).max(200),
    message: z.string().max(20_000).optional(),
    timeoutHours: z.coerce.number().int().min(1).max(720).default(72),
  }),
  fields: [
    { key: "title", label: "Ce se aprobă", kind: "text", expression: true, placeholder: "Trimitem e-mailul către {{ $json.email }}?" },
    {
      key: "message",
      label: "Mesaj de verificat (opțional)",
      kind: "textarea",
      expression: true,
      help: "Aprobatorul îl poate modifica. Pașii următori îl găsesc în {{ $json.approval.message }}.",
    },
    { key: "timeoutHours", label: "Expiră după (ore)", kind: "number", help: "Fără răspuns, elementele merg pe „respins”." },
  ],
  required: ["title"],
  inputs: ["main"],
  outputs: ["approved", "rejected"],
  portLabels: { approved: "aprobat", rejected: "respins" },
  sideEffect: "none",
  async pause(ctx, items): Promise<Pause> {
    const p = ctx.params(items[0]);
    const expiresAt = new Date(ctx.scope().now.getTime() + p.timeoutHours * UNIT_MS.hours);
    const approvalId = await openApproval({
      workflowId: ctx.workflowId,
      runId: ctx.runId,
      nodeId: ctx.node.id,
      title: p.title,
      message: p.message ?? null,
      items,
      expiresAt,
    });
    await notifyPlatformStaff({ title: "Aprobare necesară", body: p.title.slice(0, 200), url: "/platform/automations" }).catch(
      () => undefined,
    );
    return { kind: "event", event: APPROVAL_DECIDED, field: "approvalId", value: approvalId, timeout: `${p.timeoutHours}h` };
  },
  async execute(ctx, items, _inputs, resumed) {
    if (ctx.mode === "test") {
      return { approved: items.map((it) => ({ ...it, approval: { simulated: true, message: ctx.params(it).message ?? null } })), rejected: [] };
    }
    const outcome = resumed as ApprovalOutcome;
    if (!outcome?.decision) {
      const [row] = await db1.execute<{ id: string }>(
        sql`select id from tier1.workflow_approvals where run_id = ${ctx.runId} and node_id = ${ctx.node.id}`,
      );
      if (row) await expireApproval(row.id);
      return { approved: [], rejected: items.map((it) => ({ ...it, approval: { decision: "expired" } })) };
    }
    const approval = { decision: outcome.decision, message: outcome.message ?? null, decidedBy: outcome.decidedBy ?? null };
    const tagged = items.map((it) => ({ ...it, approval }));
    return outcome.decision === "approved" ? { approved: tagged, rejected: [] } : { approved: [], rejected: tagged };
  },
});

// ── Sub-workflow ─────────────────────────────────────────────────────────

/** The published version of another workflow, or a step error. */
async function publishedChild(ctxWorkflowId: string, workflowId: string, nodeName: string) {
  if (workflowId === ctxWorkflowId) throw new NodeError(`„${nodeName}”: un workflow nu se poate porni pe sine.`);
  // Read directly, not through server/workflows.ts, which imports the node
  // list this file is part of.
  const [child] = await db1
    .select({ id: workflows.id, activeVersionId: workflows.activeVersionId })
    .from(workflows)
    .where(eq(workflows.id, workflowId))
    .limit(1);
  if (!child?.activeVersionId) throw new NodeError(`„${nodeName}”: workflow-ul ales nu există sau nu este publicat.`);
  return child;
}

export const subWorkflowNode = defineNode({
  type: "sub-workflow",
  label: "Sub-workflow",
  category: "logic",
  description: "Rulează alt workflow publicat cu elementele primite și așteaptă să se termine. Acela le găsește în {{ $json.items }}.",
  params: z.object({
    workflowId: z.string().uuid("Alegeți workflow-ul."),
    timeoutMinutes: z.coerce.number().int().min(1).max(1440).default(60),
  }),
  fields: [
    { key: "workflowId", label: "Workflow", kind: "select", optionsFrom: "workflows" },
    { key: "timeoutMinutes", label: "Așteaptă cel mult (minute)", kind: "number" },
  ],
  required: ["workflowId"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "internal",
  async pause(ctx, items): Promise<Pause> {
    const p = ctx.params(items[0]);
    const child = await publishedChild(ctx.workflowId, p.workflowId, ctx.node.name);
    // A retried step finds the child run it already created.
    const [existing] = await db1
      .select({ id: workflowRuns.id })
      .from(workflowRuns)
      .where(
        and(
          eq(workflowRuns.parentRunId, ctx.runId),
          eq(workflowRuns.workflowId, child.id),
          sql`${workflowRuns.triggerData} ->> 'parentNodeId' = ${ctx.node.id}`,
        ),
      )
      .limit(1);
    const runId =
      existing?.id ??
      (await startRun({
        workflowId: child.id,
        mode: "live",
        triggerKind: "workflow",
        triggerData: { items, parentRunId: ctx.runId, parentNodeId: ctx.node.id },
        source: { versionId: child.activeVersionId! },
        parentRunId: ctx.runId,
        enqueue: false,
      }));
    return { kind: "invoke", runId, workflowId: child.id, timeout: `${p.timeoutMinutes}m` };
  },
  async execute(ctx, items, _inputs, resumed) {
    if (ctx.mode === "test") return { main: items.map((it) => ({ ...it, subWorkflow: { simulated: true } })) };
    const result = (resumed ?? {}) as { status?: string; error?: string };
    if (result.status !== "succeeded") {
      throw new NodeError(`„${ctx.node.name}”: sub-workflow-ul nu s-a terminat cu succes${result.error ? ` (${result.error})` : ""}.`);
    }
    return { main: items.map((it) => ({ ...it, subWorkflow: { status: "succeeded" } })) };
  },
});

// ── Lot ──────────────────────────────────────────────────────────────────

export const batchNode = defineNode({
  type: "batch",
  label: "Lot",
  category: "logic",
  description:
    "Împarte elementele în loturi și pornește câte o rulare a altui workflow pentru fiecare lot. Loturile rulează pe rând; nu se așteaptă terminarea lor.",
  params: z.object({
    workflowId: z.string().uuid("Alegeți workflow-ul."),
    size: z.coerce.number().int().min(1).max(500).default(100),
  }),
  fields: [
    { key: "workflowId", label: "Workflow pentru fiecare lot", kind: "select", optionsFrom: "workflows" },
    { key: "size", label: "Elemente pe lot", kind: "number" },
  ],
  required: ["workflowId"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "internal",
  async execute(ctx, items) {
    const p = ctx.params(items[0]);
    const chunks: Item[][] = [];
    for (let i = 0; i < items.length; i += p.size) chunks.push(items.slice(i, i + p.size));
    const res = await ctx.write(`${chunks.length} loturi de cel mult ${p.size}`, async () => {
      const child = await publishedChild(ctx.workflowId, p.workflowId, ctx.node.name);
      const runIds: string[] = [];
      // One run per lot. run-workflow takes one run of a workflow at a time,
      // so the lots go through in turn (the throttle).
      for (const [i, chunk] of chunks.entries()) {
        runIds.push(
          await startRun({
            workflowId: child.id,
            mode: "live",
            triggerKind: "workflow",
            triggerData: { items: chunk, batch: i + 1, batches: chunks.length, parentRunId: ctx.runId },
            source: { versionId: child.activeVersionId! },
            parentRunId: ctx.runId,
          }),
        );
      }
      return { runIds };
    });
    return { main: [{ batches: chunks.length, items: items.length, ...("simulated" in res ? res : { runIds: res.runIds }) }] };
  },
});
