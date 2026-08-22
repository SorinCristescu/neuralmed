"use server";

import { canClinical, canManage, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import {
  clinicalActivity,
  extractionQuality,
  prescriptionsReport,
  recallReport,
  type ClinicalActivity,
  type ExtractionQuality,
  type Period,
  type RecallRow,
} from "@/features/reports/server/reports";
import {
  receptionReport,
  schedulingReport,
  utilizationReport,
  type ReceptionReport,
  type SchedulingReport,
  type UtilizationRow,
} from "@/features/reports/server/operational";
import {
  collectionsReport,
  revenueReport,
  type CollectionsReport,
  type RevenueReport,
} from "@/features/reports/server/financial";
import {
  getDashboardTrendsForContext,
  type DashboardTrends,
} from "@/features/reports/server/trends";

// Reports overview (TASK-069/070) — one server action assembling exactly the
// sections the caller's ROLE allows (reports-and-notifications §2 matrix).
// Clinical numbers are the calling physician's OWN — an admin without the
// physician role gets NO clinical section, and an admin+physician sees only
// their own clinical numbers (scoping is ctx.memberId inside reports.ts).

export type ReportsOverview = {
  period: Period;
  clinical: {
    activity: ClinicalActivity;
    quality: ExtractionQuality;
    recall: RecallRow[];
    prescriptionsCount: number;
  } | null;
  operational: {
    scheduling: SchedulingReport;
    utilization: UtilizationRow[];
    reception: ReceptionReport | null; // assistant/admin only
  } | null;
  financial: { revenue: RevenueReport; collections: CollectionsReport } | null;
  canExportTeamActivity: boolean;
  canExportAccessLog: boolean;
  canExportConsents: boolean;
};

function currentMonth(): Period {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  return { fromIso: from.toISOString(), toIso: now.toISOString() };
}

export async function getReportsOverview(): Promise<ReportsOverview | null> {
  const ctx = await getPracticeContext();
  const physician = isPhysician(ctx);
  const admin = canManage(ctx);
  const clinicalStaff = canClinical(ctx); // physician or assistant
  if (!physician && !admin && !clinicalStaff) return null;
  const period = currentMonth();

  const clinical = physician
    ? {
        activity: await clinicalActivity(ctx, period),
        quality: await extractionQuality(ctx, period),
        recall: await recallReport(ctx, 6),
        prescriptionsCount: (await prescriptionsReport(ctx, period)).length,
      }
    : null;

  const operational =
    clinicalStaff || admin
      ? {
          scheduling: await schedulingReport(ctx, period),
          utilization: await utilizationReport(ctx, period),
          reception:
            admin || ctx.clinicalRole === "assistant"
              ? await receptionReport(ctx, period)
              : null,
        }
      : null;

  const financial =
    admin || physician
      ? {
          revenue: await revenueReport(
            ctx,
            { isAdmin: admin, physicianId: ctx.memberId },
            period,
          ),
          collections: await collectionsReport(
            ctx,
            { isAdmin: admin, physicianId: ctx.memberId },
            period,
          ),
        }
      : null;

  return {
    period,
    clinical,
    operational,
    financial,
    canExportTeamActivity: admin,
    canExportAccessLog: admin || physician,
    canExportConsents: admin,
  };
}

// TASK-091: the trends dashboard — same role shape as the overview:
// financial scope only for admin/physician (admin practice-wide, physician
// own subset); scheduling/utilization for any clinical staff or admin.
export async function getDashboardTrends(): Promise<DashboardTrends | null> {
  const ctx = await getPracticeContext();
  const physician = isPhysician(ctx);
  const admin = canManage(ctx);
  if (!physician && !admin && !canClinical(ctx)) return null;
  const scope =
    admin || physician ? { isAdmin: admin, physicianId: ctx.memberId } : null;
  return getDashboardTrendsForContext(ctx, scope);
}

// ── Interactive dashboard series (/reports tabs) ───────────────────────────
import {
  aiSeries,
  byPhysician,
  bySpecialty,
  physiciansList,
  receptionSeries,
  revenueSeries,
  schedulingSeries,
  type AiPoint,
  type Breakdown,
  type ReceptionPoint,
  type RevenuePoint,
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
  reception: ReceptionPoint[] | null; // admin / assistant
  ai: AiPoint[];
  revenue: RevenuePoint[] | null; // admin / physician
  canExportTeamActivity: boolean;
  canExportAccessLog: boolean;
  canExportConsents: boolean;
};

const DAY = 86_400_000;

export async function getReportsSeries(
  req: SeriesRequest,
): Promise<ReportsSeries | null> {
  const ctx = await getPracticeContext();
  const physician = isPhysician(ctx);
  const admin = canManage(ctx);
  if (!physician && !admin && !canClinical(ctx)) return null;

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
    // A physician without admin sees only their own series.
    physicianId: admin ? (req.physicianId || null) : physician ? ctx.memberId : null,
    specialty: admin ? (req.specialty || null) : null,
  };
  const scope = admin || physician ? { isAdmin: admin, physicianId: ctx.memberId } : null;

  const [physicians, scheduling, perPhysician, perSpecialty, reception, ai, revenue] =
    await Promise.all([
      physiciansList(ctx),
      schedulingSeries(ctx, f),
      byPhysician(ctx, f),
      bySpecialty(ctx, f),
      admin || ctx.clinicalRole === "assistant" ? receptionSeries(ctx, f) : null,
      aiSeries(ctx, f),
      scope ? revenueSeries(ctx, f, scope) : null,
    ]);

  return {
    bucket: f.bucket,
    physicians,
    scheduling,
    byPhysician: perPhysician,
    bySpecialty: perSpecialty,
    reception,
    ai,
    revenue,
    canExportTeamActivity: admin,
    canExportAccessLog: admin || physician,
    canExportConsents: admin,
  };
}
