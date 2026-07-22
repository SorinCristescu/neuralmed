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
