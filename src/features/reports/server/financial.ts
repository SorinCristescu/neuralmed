import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import type { Period } from "@/features/reports/server/reports";

// Financial reports (TASK-070, §2.3) — Admin practice-wide; a physician gets
// their OWN subset (own-appointment invoices), same scope split as the
// invoicing UI (TASK-067). All tier1 — invoices carry no clinical content.
// Deferred per spec: documented-vs-billed (v2, alert only) and the platform-
// subscription report (the Stripe customer portal already serves it).

export type FinancialScope = { isAdmin: boolean; physicianId: string };

const scopeClause = (ctx: PracticeContext, scope: FinancialScope) =>
  scope.isAdmin
    ? sql``
    : sql`and a.physician_id = ${scope.physicianId}`;

// --- Revenue by month + by service (visit type) ------------------------------

export type RevenueReport = {
  totalCents: number;
  paidCents: number;
  byMonth: { month: string; issuedCents: number; paidCents: number }[];
  byService: { service: string; cents: number }[];
};

export async function revenueReport(
  ctx: PracticeContext,
  scope: FinancialScope,
  period: Period,
): Promise<RevenueReport> {
  const rows = (await db1.execute(sql`
    select to_char(date_trunc('month', coalesce(i.issued_at, i.created_at)), 'YYYY-MM') as month,
           i.status, i.total_cents, i.lines
    from tier1.invoices i
    left join tier1.appointments a on a.id = i.appointment_id
    where i.practice_id = ${ctx.practiceId}
      and i.status in ('issued', 'paid')
      and coalesce(i.issued_at, i.created_at)
            between ${period.fromIso}::timestamptz and ${period.toIso}::timestamptz
      ${scopeClause(ctx, scope)}
    order by month
  `)) as unknown as {
    month: string;
    status: string;
    total_cents: number;
    lines: { description?: string; qty?: number; unit_cents?: number }[];
  }[];

  const byMonth = new Map<string, { issuedCents: number; paidCents: number }>();
  const byService = new Map<string, number>();
  let totalCents = 0;
  let paidCents = 0;
  for (const r of rows) {
    totalCents += r.total_cents;
    if (r.status === "paid") paidCents += r.total_cents;
    const m = byMonth.get(r.month) ?? { issuedCents: 0, paidCents: 0 };
    m.issuedCents += r.total_cents;
    if (r.status === "paid") m.paidCents += r.total_cents;
    byMonth.set(r.month, m);
    for (const line of Array.isArray(r.lines) ? r.lines : []) {
      const key = line.description ?? "—";
      byService.set(key, (byService.get(key) ?? 0) + (line.unit_cents ?? 0) * (line.qty ?? 1));
    }
  }
  return {
    totalCents,
    paidCents,
    byMonth: [...byMonth.entries()].map(([month, v]) => ({ month, ...v })),
    byService: [...byService.entries()]
      .map(([service, cents]) => ({ service, cents }))
      .sort((a, b) => b.cents - a.cents),
  };
}

// --- Billing & collections ----------------------------------------------------

export type CollectionsReport = {
  draft: number;
  issued: number;
  paid: number;
  voided: number;
  outstandingCents: number;
};

export async function collectionsReport(
  ctx: PracticeContext,
  scope: FinancialScope,
  period: Period,
): Promise<CollectionsReport> {
  const [row] = (await db1.execute(sql`
    select
      count(*) filter (where i.status = 'draft')::int as draft,
      count(*) filter (where i.status = 'issued')::int as issued,
      count(*) filter (where i.status = 'paid')::int as paid,
      count(*) filter (where i.status = 'void')::int as voided,
      coalesce(sum(i.total_cents) filter (where i.status = 'issued'), 0)::int as outstanding
    from tier1.invoices i
    left join tier1.appointments a on a.id = i.appointment_id
    where i.practice_id = ${ctx.practiceId}
      and i.created_at between ${period.fromIso}::timestamptz and ${period.toIso}::timestamptz
      ${scopeClause(ctx, scope)}
  `)) as unknown as {
    draft: number;
    issued: number;
    paid: number;
    voided: number;
    outstanding: number;
  }[];
  return {
    draft: row.draft,
    issued: row.issued,
    paid: row.paid,
    voided: row.voided,
    outstandingCents: row.outstanding,
  };
}
