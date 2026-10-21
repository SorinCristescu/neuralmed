import "server-only";

import { sql } from "drizzle-orm";

import { listOpenAnomalies } from "@/features/medicines/server/anomalies";
import {
  ONBOARDING_STATES,
  type OnboardingState,
  STEP_LABELS,
} from "@/features/onboarding/steps";
import { db1 } from "@/lib/db/tier1/client";
import { practices, userAccounts } from "@/lib/db/tier1/schema";
import { notReceptionTestPractice } from "@/features/reception-lab/testCabinet";

export type PlatformOverview = {
  kpis: {
    totalClients: number;
    activeClients: number;
    onboardingClients: number;
    newClientsThisWeek: number;
    userAccounts: number;
    openAnomalies: number;
  };
  funnel: { state: OnboardingState; label: string; count: number }[];
  todos: { label: string; count: number }[];
};

// Platform landing aggregates — all tier1, unscoped. No PHI.
export async function getPlatformOverview(): Promise<PlatformOverview> {
  const [agg] = await db1
    .select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${practices.onboardingState} = 'active')::int`,
      onboarding: sql<number>`count(*) filter (where ${practices.onboardingState} <> 'active')::int`,
      newThisWeek: sql<number>`count(*) filter (where ${practices.createdAt} > now() - interval '7 days')::int`,
    })
    .from(practices)
    .where(notReceptionTestPractice);

  const funnelRows = await db1
    .select({
      state: practices.onboardingState,
      count: sql<number>`count(*)::int`,
    })
    .from(practices)
    .where(notReceptionTestPractice)
    .groupBy(practices.onboardingState);
  const funnelByState = new Map(funnelRows.map((r) => [r.state, r.count]));

  const [userAgg] = await db1
    .select({ total: sql<number>`count(*)::int` })
    .from(userAccounts);

  const openAnomalies = (await listOpenAnomalies()).length;

  // Fixed onboarding order so the funnel always shows all five stages.
  const funnel = ONBOARDING_STATES.map((state) => ({
    state,
    label: STEP_LABELS[state],
    count: funnelByState.get(state) ?? 0,
  }));

  return {
    kpis: {
      totalClients: agg?.total ?? 0,
      activeClients: agg?.active ?? 0,
      onboardingClients: agg?.onboarding ?? 0,
      newClientsThisWeek: agg?.newThisWeek ?? 0,
      userAccounts: userAgg?.total ?? 0,
      openAnomalies,
    },
    funnel,
    todos: [
      { label: "Anomalii nomenclator deschise", count: openAnomalies },
      {
        label: "Cabinete în onboarding",
        count: (agg?.onboarding ?? 0),
      },
    ],
  };
}
