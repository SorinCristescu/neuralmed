"use server";

import { sql } from "drizzle-orm";

import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";

// Platform cross-client reports (W5 — TASK-114). tier1 truths only: the
// tier2-derived series comes exclusively from the nightly rollup (counts).
// Visible to any platform staff (it's the business overview, not billing).

export type PlatformReports = {
  signupsByMonth: { month: string; count: number }[];
  onboardingStates: { state: string; count: number }[];
  appointmentsByMonth: { month: string; count: number }[];
  confirmedNotesByWeek: { week: string; count: number }[];
};

export async function getPlatformReports(): Promise<PlatformReports | null> {
  const ctx = await getPlatformContext();
  if (!ctx) return null;

  const signups = (await db1.execute(sql`
    select to_char(date_trunc('month', created_at), 'YYYY-MM') as month,
           count(*)::int as n
    from tier1.practices
    where created_at > now() - interval '12 months'
    group by 1 order by 1
  `)) as unknown as { month: string; n: number }[];

  const states = (await db1.execute(sql`
    select onboarding_state as state, count(*)::int as n
    from tier1.practices group by 1 order by 2 desc
  `)) as unknown as { state: string; n: number }[];

  const appts = (await db1.execute(sql`
    select to_char(date_trunc('month', starts_at), 'YYYY-MM') as month,
           count(*)::int as n
    from tier1.appointments
    where starts_at > now() - interval '6 months' and starts_at < now()
    group by 1 order by 1
  `)) as unknown as { month: string; n: number }[];

  const notes = (await db1.execute(sql`
    select to_char(date_trunc('week', day), 'YYYY-MM-DD') as week,
           sum(confirmed_notes)::int as n
    from tier1.platform_daily_stats
    where day > now() - interval '12 weeks'
    group by 1 order by 1
  `)) as unknown as { week: string; n: number }[];

  return {
    signupsByMonth: signups.map((r) => ({ month: r.month, count: r.n })),
    onboardingStates: states.map((r) => ({ state: r.state, count: r.n })),
    appointmentsByMonth: appts.map((r) => ({ month: r.month, count: r.n })),
    confirmedNotesByWeek: notes.map((r) => ({ week: r.week, count: r.n })),
  };
}
