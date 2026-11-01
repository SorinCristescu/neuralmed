import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  utilizationReport,
  type UtilizationRow,
} from "@/features/reports/server/operational";
import type { Period } from "@/features/reports/server/reports";

// Practice dashboard trends (TASK-091) — tier1 aggregates ONLY, six months
// back, scoped like /reports (7.11): `physicianId` is a physician's own
// activity, null the whole cabinet (the administrator).

export const TREND_MONTHS = 6;

export type MonthlyScheduling = {
  month: string; // 'YYYY-MM'
  total: number;
  noShow: number;
  cancelled: number;
};

export type DashboardTrends = {
  period: Period;
  scheduling: MonthlyScheduling[];
  utilization: UtilizationRow[];
};

export function trendPeriod(now: Date = new Date()): Period {
  const from = new Date(now.getFullYear(), now.getMonth() - (TREND_MONTHS - 1), 1);
  return { fromIso: from.toISOString(), toIso: now.toISOString() };
}

export async function monthlyScheduling(
  ctx: PracticeContext,
  period: Period,
  physicianId: string | null = null,
): Promise<MonthlyScheduling[]> {
  const rows = (await db1.execute(sql`
    select to_char(date_trunc('month', starts_at), 'YYYY-MM') as month,
           count(*)::int as total,
           count(*) filter (where status = 'no_show')::int as no_show,
           count(*) filter (where status = 'cancelled')::int as cancelled
    from tier1.appointments
    where practice_id = ${ctx.practiceId}
      and starts_at between ${period.fromIso}::timestamptz
                        and ${period.toIso}::timestamptz
      ${physicianId ? sql`and physician_id = ${physicianId}` : sql``}
    group by 1
    order by 1
  `)) as unknown as {
    month: string;
    total: number;
    no_show: number;
    cancelled: number;
  }[];
  return rows.map((r) => ({
    month: r.month,
    total: r.total,
    noShow: r.no_show,
    cancelled: r.cancelled,
  }));
}

export async function getDashboardTrendsForContext(
  ctx: PracticeContext,
  physicianId: string | null,
  now: Date = new Date(),
): Promise<DashboardTrends> {
  const period = trendPeriod(now);
  return {
    period,
    scheduling: await monthlyScheduling(ctx, period, physicianId),
    utilization: await utilizationReport(ctx, period, physicianId),
  };
}
