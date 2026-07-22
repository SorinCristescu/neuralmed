"use server";

import { sql } from "drizzle-orm";

import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";

// Platform billing + financial reads (W3 — TASK-110/111). ALL tier1, ALL
// read-only: the platform SHOWS subscription state and money aggregates; it
// never mutates billing (Stripe's dashboard is the write surface, the
// webhook is the sync). Gate: the `billing` capability (superAdmin +
// financial role).

async function requireBillingCap(): Promise<boolean> {
  const ctx = await getPlatformContext();
  return !!ctx && platformCaps(ctx).billing;
}

// Monthly list prices (EUR cents) — mirrors TIER_CONFIG in
// features/billing/server/stripe.ts; duplicated as data (not imported) so
// the platform plane never pulls the Stripe SDK module graph.
const TIER_PRICE_EUR_CENTS: Record<string, number> = {
  starter: 149_00,
  professional: 349_00,
  premium: 599_00,
};

export type ClientSubscriptionRow = {
  practiceId: string;
  name: string;
  tier: string;
  billingStatus: string;
  graceUntil: string | null;
  stripeCustomerId: string | null;
  physicianCount: number;
};

export async function listClientSubscriptions(): Promise<
  ClientSubscriptionRow[] | null
> {
  if (!(await requireBillingCap())) return null;
  const rows = (await db1.execute(sql`
    select p.id, p.name, p.subscription_tier, p.billing_status, p.grace_until,
           p.stripe_customer_id,
           (select count(*)::int from tier1.members m
            where m.practice_id = p.id and m.role = 'physician') as physicians
    from tier1.practices p
    order by p.name
  `)) as unknown as {
    id: string;
    name: string;
    subscription_tier: string;
    billing_status: string;
    grace_until: string | Date | null;
    stripe_customer_id: string | null;
    physicians: number;
  }[];
  return rows.map((r) => ({
    practiceId: r.id,
    name: r.name,
    tier: r.subscription_tier,
    billingStatus: r.billing_status,
    graceUntil: r.grace_until ? new Date(r.grace_until).toISOString() : null,
    stripeCustomerId: r.stripe_customer_id,
    physicianCount: r.physicians,
  }));
}

export type FinancialOverview = {
  // Estimated committed MRR from ACTIVE subscriptions at list price (base
  // tier only — seat billing arrives with real Stripe quantities; labeled
  // an estimate in the UI).
  estimatedMrrEurCents: number;
  tierMix: { tier: string; count: number }[];
  statusMix: { status: string; count: number }[];
  churnEvents90d: number;
  invoiceVolume: { month: string; count: number; totalCents: number }[];
};

export async function getFinancialOverview(): Promise<FinancialOverview | null> {
  if (!(await requireBillingCap())) return null;

  const mix = (await db1.execute(sql`
    select subscription_tier as tier, billing_status as status, count(*)::int as n
    from tier1.practices
    group by 1, 2
  `)) as unknown as { tier: string; status: string; n: number }[];

  const tierMap = new Map<string, number>();
  const statusMap = new Map<string, number>();
  let mrr = 0;
  for (const row of mix) {
    tierMap.set(row.tier, (tierMap.get(row.tier) ?? 0) + row.n);
    statusMap.set(row.status, (statusMap.get(row.status) ?? 0) + row.n);
    if (row.status === "active") {
      mrr += (TIER_PRICE_EUR_CENTS[row.tier] ?? 0) * row.n;
    }
  }

  const churn = (await db1.execute(sql`
    select count(*)::int as n from tier1.billing_events
    where billing_status = 'grace'
      and stripe_event_type = 'customer.subscription.deleted'
      and created_at > now() - interval '90 days'
  `)) as unknown as { n: number }[];

  // Practice-issued invoice volume (their patient billing, cross-client) —
  // a product-usage signal, not NeuralMed revenue.
  const volume = (await db1.execute(sql`
    select to_char(date_trunc('month', coalesce(issued_at, created_at)), 'YYYY-MM') as month,
           count(*)::int as n, coalesce(sum(total_cents), 0)::bigint as total
    from tier1.invoices
    where status in ('issued', 'paid')
      and coalesce(issued_at, created_at) > now() - interval '6 months'
    group by 1 order by 1
  `)) as unknown as { month: string; n: number; total: string | number }[];

  return {
    estimatedMrrEurCents: mrr,
    tierMix: [...tierMap.entries()].map(([tier, count]) => ({ tier, count })),
    statusMix: [...statusMap.entries()].map(([status, count]) => ({ status, count })),
    churnEvents90d: churn[0]?.n ?? 0,
    invoiceVolume: volume.map((v) => ({
      month: v.month,
      count: v.n,
      totalCents: Number(v.total),
    })),
  };
}
