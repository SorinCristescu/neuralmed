import { desc, eq, sql } from "drizzle-orm";

import { applyStagedSnapshot } from "@/features/medicines/sync/engine";
import { MED_SOURCES, type MedSource } from "@/features/medicines/sources";
import { db1 } from "@/lib/db/tier1/client";
import { medSyncAnomaly, medSyncRun } from "@/lib/db/tier1/schema";

// Anomaly queue core (brief §5.3): open anomalies + a resolve action
// (apply / reject), auditable via the resolution jsonb. Platform-operator
// concern — the queue is GLOBAL (one resolution affects every practice), so
// access is gated on MEDICINES_ADMIN_CLERK_IDS, not practice admin.
// Follows the tasks pattern: claim-first status change, no deletes.

export function medicinesOperatorIds(): string[] {
  return (process.env.MEDICINES_ADMIN_CLERK_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isMedicinesOperator(clerkUserId: string | undefined): boolean {
  return !!clerkUserId && medicinesOperatorIds().includes(clerkUserId);
}

export type OpenAnomaly = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  createdAt: Date;
};

export async function listOpenAnomalies(): Promise<OpenAnomaly[]> {
  const rows = await db1
    .select({
      id: medSyncAnomaly.id,
      kind: medSyncAnomaly.kind,
      payload: medSyncAnomaly.payload,
      createdAt: medSyncAnomaly.createdAt,
    })
    .from(medSyncAnomaly)
    .where(eq(medSyncAnomaly.resolved, false))
    .orderBy(desc(medSyncAnomaly.createdAt))
    .limit(100);
  return rows as OpenAnomaly[];
}

export type SourceStatus = {
  source: string;
  lastRunAt: Date | null;
  lastOutcome: string | null;
  lastSuccessAt: Date | null; // applied or unchanged
  rowsIn: number | null;
};

export async function listSourceStatus(): Promise<SourceStatus[]> {
  const out: SourceStatus[] = [];
  for (const source of MED_SOURCES) {
    const [last] = await db1
      .select({
        startedAt: medSyncRun.startedAt,
        outcome: medSyncRun.outcome,
        rowsIn: medSyncRun.rowsIn,
      })
      .from(medSyncRun)
      .where(eq(medSyncRun.source, source))
      .orderBy(desc(medSyncRun.startedAt))
      .limit(1);
    const [success] = await db1
      .select({ startedAt: medSyncRun.startedAt })
      .from(medSyncRun)
      .where(
        sql`${medSyncRun.source} = ${source} AND ${medSyncRun.outcome} IN ('applied','unchanged')`,
      )
      .orderBy(desc(medSyncRun.startedAt))
      .limit(1);
    out.push({
      source,
      lastRunAt: last?.startedAt ?? null,
      lastOutcome: last?.outcome ?? null,
      lastSuccessAt: success?.startedAt ?? null,
      rowsIn: last?.rowsIn ?? null,
    });
  }
  return out;
}

export type ResolveDecision = "apply" | "reject";

export async function resolveAnomaly(
  actorClerkId: string,
  input: { anomalyId: string; decision: ResolveDecision; note?: string },
): Promise<
  | { ok: true; applied: boolean }
  | { ok: false; error: string }
> {
  // Claim first (first-wins, tasks pattern) so two admins can't double-apply.
  const claimed = await db1
    .update(medSyncAnomaly)
    .set({
      resolved: true,
      resolvedBy: actorClerkId,
      resolvedAt: new Date(),
      resolution: { decision: input.decision, note: input.note ?? null },
    })
    .where(
      sql`${medSyncAnomaly.id} = ${input.anomalyId} AND ${medSyncAnomaly.resolved} = false`,
    )
    .returning({ id: medSyncAnomaly.id, kind: medSyncAnomaly.kind, payload: medSyncAnomaly.payload });
  if (claimed.length === 0) {
    return { ok: false, error: "Anomalia nu există sau a fost deja rezolvată." };
  }

  if (input.decision === "reject") return { ok: true, applied: false };

  const payload = claimed[0].payload as {
    snapshotId?: string;
    source?: string;
    validFrom?: string;
  };
  if (!payload.snapshotId || !payload.source) {
    // Not a staged-snapshot anomaly (e.g. staleness) — nothing to apply.
    return { ok: true, applied: false };
  }
  try {
    const result = await applyStagedSnapshot(
      payload.source as MedSource,
      payload.snapshotId,
      { validFrom: payload.validFrom },
    );
    await db1
      .update(medSyncAnomaly)
      .set({
        resolution: {
          decision: "apply",
          note: input.note ?? null,
          syncRunId: result.runId,
          outcome: result.outcome,
        },
      })
      .where(eq(medSyncAnomaly.id, input.anomalyId));
    return { ok: true, applied: result.outcome === "applied" };
  } catch (err) {
    // Un-claim so the anomaly stays visible; the failure is in the run log.
    await db1
      .update(medSyncAnomaly)
      .set({ resolved: false, resolvedBy: null, resolvedAt: null, resolution: null })
      .where(eq(medSyncAnomaly.id, input.anomalyId));
    return { ok: false, error: `Aplicarea a eșuat: ${String(err)}` };
  }
}
