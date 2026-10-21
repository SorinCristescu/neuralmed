import "server-only";

import { and, desc, eq, gt, sql } from "drizzle-orm";

import { inngest } from "@/inngest/client";
import type { Item } from "@/features/workflows/types";
import { db1 } from "@/lib/db/tier1/client";
import { workflowApprovals, workflows } from "@/lib/db/tier1/schema";

// Approvals (docs/plans/automatizari.md, step 15). An "Aprobare" node opens
// one row per run and waits for APPROVAL_DECIDED; Automatizări → Aprobări
// decides it (the approver may edit the message first). Past expires_at the
// run's wait times out and the row is marked expired.

export const APPROVAL_DECIDED = "workflow/approval.decided";

/** Items kept on the approval for the approver to see. */
const PREVIEW_ITEMS = 50;

export async function openApproval(input: {
  workflowId: string;
  runId: string;
  nodeId: string;
  title: string;
  message: string | null;
  items: Item[];
  expiresAt: Date;
}): Promise<string> {
  const values = {
    workflowId: input.workflowId,
    runId: input.runId,
    nodeId: input.nodeId,
    title: input.title,
    message: input.message,
    items: input.items.slice(0, PREVIEW_ITEMS),
    itemCount: input.items.length,
    expiresAt: input.expiresAt,
  };
  // A retried step finds the approval it already opened.
  const [row] = await db1
    .insert(workflowApprovals)
    .values(values)
    .onConflictDoUpdate({ target: [workflowApprovals.runId, workflowApprovals.nodeId], set: { title: values.title } })
    .returning({ id: workflowApprovals.id });
  return row.id;
}

export async function expireApproval(approvalId: string): Promise<void> {
  await db1
    .update(workflowApprovals)
    .set({ status: "expired" })
    .where(and(eq(workflowApprovals.id, approvalId), eq(workflowApprovals.status, "pending")));
}

export async function listPendingApprovals() {
  return db1
    .select({
      id: workflowApprovals.id,
      workflowId: workflowApprovals.workflowId,
      workflowName: workflows.name,
      runId: workflowApprovals.runId,
      title: workflowApprovals.title,
      message: workflowApprovals.message,
      items: workflowApprovals.items,
      itemCount: workflowApprovals.itemCount,
      expiresAt: workflowApprovals.expiresAt,
      createdAt: workflowApprovals.createdAt,
    })
    .from(workflowApprovals)
    .innerJoin(workflows, eq(workflows.id, workflowApprovals.workflowId))
    .where(and(eq(workflowApprovals.status, "pending"), gt(workflowApprovals.expiresAt, sql`now()`)))
    .orderBy(desc(workflowApprovals.createdAt))
    .limit(100);
}

export type Decision = "approved" | "rejected";

// Records the decision (first one wins) and wakes the waiting run.
export async function decideApproval(
  actor: string,
  approvalId: string,
  decision: Decision,
  message: string | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const [row] = await db1
    .update(workflowApprovals)
    .set({ status: decision, decidedBy: actor, decidedAt: new Date(), ...(message !== null ? { message } : {}) })
    .where(
      and(
        eq(workflowApprovals.id, approvalId),
        eq(workflowApprovals.status, "pending"),
        gt(workflowApprovals.expiresAt, sql`now()`),
      ),
    )
    .returning({ id: workflowApprovals.id, message: workflowApprovals.message });
  if (!row) return { ok: false, message: "Aprobarea a fost deja decisă sau a expirat." };
  await inngest.send({
    name: APPROVAL_DECIDED,
    data: { approvalId, decision, message: row.message, decidedBy: actor },
  });
  return { ok: true };
}
