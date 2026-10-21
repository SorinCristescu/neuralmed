import "server-only";

import { and, eq, inArray, lte, sql } from "drizzle-orm";

import { nextRuns } from "@/features/workflows/schedule";
import { startRun } from "@/features/workflows/server/runs";
import { db1 } from "@/lib/db/tier1/client";
import { workflows, workflowTriggers } from "@/lib/db/tier1/schema";

// The scheduler (step 11): every minute, claim the schedule triggers that
// are due, move each to its next time, then start their runs. The claim and
// the move happen in one transaction with SKIP LOCKED, so two overlapping
// ticks can never start the same run twice.

const BATCH = 50;

export async function runDueSchedules(now: Date): Promise<{ started: number }> {
  const due = await db1.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: workflowTriggers.id,
        workflowId: workflowTriggers.workflowId,
        versionId: workflowTriggers.versionId,
        config: workflowTriggers.config,
        nextRunAt: workflowTriggers.nextRunAt,
      })
      .from(workflowTriggers)
      .where(
        and(
          eq(workflowTriggers.kind, "schedule"),
          eq(workflowTriggers.enabled, true),
          lte(workflowTriggers.nextRunAt, now),
          // A subquery, not a join: FOR UPDATE then locks trigger rows only
          // (Postgres refuses a schema-qualified FOR UPDATE OF).
          inArray(
            workflowTriggers.workflowId,
            tx.select({ id: workflows.id }).from(workflows).where(eq(workflows.status, "active")),
          ),
        ),
      )
      .limit(BATCH)
      .for("update", { skipLocked: true });

    for (const r of rows) {
      const cron = String((r.config as { cron?: string }).cron ?? "");
      let next: Date | null = null;
      try {
        // From now, not from the missed time: a long outage runs once, not N times.
        next = nextRuns(cron, now, 1)[0];
      } catch {
        next = null; // a broken expression stops the schedule instead of looping
      }
      await tx
        .update(workflowTriggers)
        .set({ nextRunAt: next, ...(next ? {} : { enabled: false }) })
        .where(eq(workflowTriggers.id, r.id));
    }
    return rows;
  });

  for (const r of due) {
    await startRun({
      workflowId: r.workflowId,
      mode: "live",
      triggerKind: "schedule",
      triggerData: { scheduledAt: r.nextRunAt?.toISOString() ?? now.toISOString() },
      source: { versionId: r.versionId },
    });
  }
  return { started: due.length };
}

/** Next scheduled time per workflow, for the list. */
export async function nextScheduled() {
  return db1
    .select({ workflowId: workflowTriggers.workflowId, nextRunAt: workflowTriggers.nextRunAt })
    .from(workflowTriggers)
    .where(and(eq(workflowTriggers.kind, "schedule"), eq(workflowTriggers.enabled, true), sql`${workflowTriggers.nextRunAt} is not null`));
}
