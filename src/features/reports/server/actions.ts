"use server";

import { getPracticeContext } from "@/lib/auth/context";
import { reportsScope } from "@/features/reports/scope";
import {
  getDashboardTrendsForContext,
  type DashboardTrends,
} from "@/features/reports/server/trends";

// Rapoarte (7.11): the physician sees their own activity, the administrator
// the whole cabinet (features/reports/scope.ts). Nobody else gets data, the
// same rule as the page (canOpen "reports").

// TASK-091: the trends page — scheduling for the caller's scope.
export async function getDashboardTrends(): Promise<DashboardTrends | null> {
  const ctx = await getPracticeContext();
  const scope = reportsScope(ctx, {});
  if (!scope) return null;
  return getDashboardTrendsForContext(ctx, scope.physicianId);
}

// ── Interactive dashboard series (/reports tabs) ───────────────────────────
import {
  aiSeries,
  byPhysician,
  bySpecialty,
  physiciansList,
  receptionSeries,
  schedulingSeries,
  type AiPoint,
  type Breakdown,
  type ReceptionPoint,
  type SchedulingPoint,
} from "@/features/reports/server/series";

export type SeriesRequest = {
  fromIso: string;
  toIso: string;
  physicianId?: string | null;
  specialty?: string | null;
};

export type ReportsSeries = {
  bucket: "day" | "week" | "month";
  physicians: { id: string; name: string; specialty: string | null }[];
  scheduling: SchedulingPoint[];
  byPhysician: Breakdown;
  bySpecialty: Breakdown;
  /** The Recepția AI's phone calls — the administrator only. */
  reception: ReceptionPoint[] | null;
  ai: AiPoint[];
  /** "cabinet": every AI counter; "own": only the caller's scribe drafts. */
  aiUsage: "cabinet" | "own";
  canExportTeamActivity: boolean;
  canExportAccessLog: boolean;
  canExportConsents: boolean;
};

const DAY = 86_400_000;

export async function getReportsSeries(
  req: SeriesRequest,
): Promise<ReportsSeries | null> {
  const ctx = await getPracticeContext();
  const scope = reportsScope(ctx, req);
  if (!scope) return null;
  const admin = scope.aiUsage === "cabinet";

  const from = new Date(req.fromIso);
  const to = new Date(req.toIso);
  if (Number.isNaN(+from) || Number.isNaN(+to) || to <= from) return null;
  // Cap at two years, bucket by range so a chart never has >200 points.
  const span = Math.min(to.getTime() - from.getTime(), 730 * DAY);
  const bucket = span <= 100 * DAY ? "day" : span <= 400 * DAY ? "week" : "month";
  const f = {
    fromIso: new Date(to.getTime() - span).toISOString(),
    toIso: to.toISOString(),
    bucket: bucket as "day" | "week" | "month",
    physicianId: scope.physicianId,
    specialty: scope.specialty,
  };

  const [physicians, scheduling, perPhysician, perSpecialty, reception, ai] =
    await Promise.all([
      physiciansList(ctx, scope.physicianId && !admin ? scope.physicianId : null),
      schedulingSeries(ctx, f),
      byPhysician(ctx, f),
      bySpecialty(ctx, f),
      scope.reception ? receptionSeries(ctx, f) : null,
      aiSeries(ctx, f, scope.aiUsage),
    ]);

  return {
    bucket: f.bucket,
    physicians,
    scheduling,
    byPhysician: perPhysician,
    bySpecialty: perSpecialty,
    reception,
    ai,
    aiUsage: scope.aiUsage,
    canExportTeamActivity: admin,
    canExportAccessLog: true,
    canExportConsents: admin,
  };
}
