import { and, desc, eq, inArray } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { medSyncAnomaly, medSyncRun } from "@/lib/db/tier1/schema";

import { SOURCE_CONFIGS, MED_SOURCES, type MedSource } from "../sources";
import { writeAnomaly } from "./engine";

// Staleness alarm (brief §5.4) — the one that catches SILENT death. Runs
// daily, INDEPENDENT of the sync jobs, so it still fires when they're broken.
// source_unavailable is expected for CANAMED during correction windows: it
// does NOT reset the staleness clock (only applied/unchanged do) but it never
// pages on its own. A hard `failed` run also doesn't count as success.

const DAY_MS = 24 * 60 * 60 * 1000;

export type StalenessLevel = "ok" | "warn" | "alarm";

export type StalenessReport = {
  source: MedSource;
  lastSuccessAt: Date | null;
  daysSince: number | null;
  level: StalenessLevel;
};

function level(
  daysSince: number | null,
  warnDays: number,
  alarmDays: number,
): StalenessLevel {
  if (daysSince === null) return "alarm"; // never synced is the worst case
  if (daysSince >= alarmDays) return "alarm";
  if (daysSince >= warnDays) return "warn";
  return "ok";
}

// Pure evaluation — `now` injected so tests are deterministic.
export function evaluateStaleness(
  source: MedSource,
  lastSuccessAt: Date | null,
  now: Date,
): StalenessReport {
  const { warnDays, alarmDays } = SOURCE_CONFIGS[source].staleness;
  const daysSince =
    lastSuccessAt === null
      ? null
      : Math.floor((now.getTime() - lastSuccessAt.getTime()) / DAY_MS);
  return { source, lastSuccessAt, daysSince, level: level(daysSince, warnDays, alarmDays) };
}

async function lastSuccessAt(source: MedSource): Promise<Date | null> {
  const [row] = await db1
    .select({ startedAt: medSyncRun.startedAt })
    .from(medSyncRun)
    .where(
      and(
        eq(medSyncRun.source, source),
        inArray(medSyncRun.outcome, ["applied", "unchanged"]),
      ),
    )
    .orderBy(desc(medSyncRun.startedAt))
    .limit(1);
  return row?.startedAt ?? null;
}

// Idempotent while a source stays stale: don't raise a fresh anomaly every
// daily run. Staleness anomalies are few — fetch the open ones and match the
// source+level in the payload.
async function alreadyOpen(source: MedSource, level: StalenessLevel): Promise<boolean> {
  const open = await db1
    .select({ payload: medSyncAnomaly.payload })
    .from(medSyncAnomaly)
    .where(and(eq(medSyncAnomaly.kind, "staleness"), eq(medSyncAnomaly.resolved, false)));
  return open.some((a) => {
    const p = a.payload as { source?: string; level?: string };
    return p.source === source && p.level === level;
  });
}

export type StalenessRunResult = {
  reports: StalenessReport[];
  raised: { source: MedSource; level: StalenessLevel }[];
};

// The `applied`/`unchanged`-only success query is exported so tests can
// assert directly that a `source_unavailable` run is not treated as success.
export { lastSuccessAt };

// The job core: evaluate every source, raise an anomaly for any warn/alarm
// not already open. Returns what it saw + raised (for the caller to email).
// `getLastSuccess` is injectable so tests drive deterministic timestamps on
// the shared DB; production uses the real per-source query.
export async function runStalenessCheck(
  now: Date,
  getLastSuccess: (source: MedSource) => Promise<Date | null> = lastSuccessAt,
): Promise<StalenessRunResult> {
  const runStart = await db1
    .insert(medSyncRun)
    .values({ source: "staleness" })
    .returning({ id: medSyncRun.id });
  const runId = runStart[0].id;

  const reports: StalenessReport[] = [];
  const raised: { source: MedSource; level: StalenessLevel }[] = [];
  for (const source of MED_SOURCES) {
    const report = evaluateStaleness(source, await getLastSuccess(source), now);
    reports.push(report);
    if (report.level === "ok") continue;
    if (await alreadyOpen(source, report.level)) continue;
    await writeAnomaly(runId, "staleness", {
      source,
      level: report.level,
      daysSince: report.daysSince,
      lastSuccessAt: report.lastSuccessAt?.toISOString() ?? null,
    });
    raised.push({ source, level: report.level });
  }

  await db1
    .update(medSyncRun)
    .set({ finishedAt: now, outcome: raised.length > 0 ? "escalated" : "unchanged" })
    .where(eq(medSyncRun.id, runId));
  return { reports, raised };
}
