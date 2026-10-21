import { sql } from "drizzle-orm";

import {
  sendPracticeAdminEmail,
  type EmailSender,
  sendViaResend,
} from "@/features/notifications/server/email";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

import { inngest } from "./client";
import { notReceptionTestPractice } from "@/features/reception-lab/testCabinet";

// Monthly practice report (TASK-071, §3.3 "Monthly activity report"). First
// of the month, per practice: TIER1-ONLY aggregates (appointments, no-show
// rate, invoices issued/paid) for the PREVIOUS month → admin email via
// Resend. No PHI — business figures only, exactly what the admin role may
// see. In-app, the same numbers live on /reports (the email is a nudge, not
// the record).

export type MonthlyFigures = {
  month: string; // 'YYYY-MM'
  appointments: number;
  noShow: number;
  cancelled: number;
  invoicesIssued: number;
  issuedCents: number;
  paidCents: number;
};

export async function monthlyFigures(
  practiceId: string,
  monthStart: Date,
): Promise<MonthlyFigures> {
  const monthEnd = new Date(
    monthStart.getFullYear(),
    monthStart.getMonth() + 1,
    1,
  );
  const fromIso = monthStart.toISOString();
  const toIso = monthEnd.toISOString();

  const [appts] = (await db1.execute(sql`
    select count(*)::int as total,
           count(*) filter (where status = 'no_show')::int as no_show,
           count(*) filter (where status = 'cancelled')::int as cancelled
    from tier1.appointments
    where practice_id = ${practiceId}
      and starts_at >= ${fromIso}::timestamptz and starts_at < ${toIso}::timestamptz
  `)) as unknown as { total: number; no_show: number; cancelled: number }[];

  const [inv] = (await db1.execute(sql`
    select count(*) filter (where status in ('issued','paid'))::int as issued,
           coalesce(sum(total_cents) filter (where status in ('issued','paid')), 0)::int as issued_cents,
           coalesce(sum(total_cents) filter (where status = 'paid'), 0)::int as paid_cents
    from tier1.invoices
    where practice_id = ${practiceId}
      and coalesce(issued_at, created_at) >= ${fromIso}::timestamptz
      and coalesce(issued_at, created_at) < ${toIso}::timestamptz
  `)) as unknown as { issued: number; issued_cents: number; paid_cents: number }[];

  return {
    month: `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, "0")}`,
    appointments: appts.total,
    noShow: appts.no_show,
    cancelled: appts.cancelled,
    invoicesIssued: inv.issued,
    issuedCents: inv.issued_cents,
    paidCents: inv.paid_cents,
  };
}

export function monthlyEmailBody(practiceName: string, f: MonthlyFigures): string {
  const ron = (c: number) => `${(c / 100).toLocaleString("ro-RO")} RON`;
  return (
    `Raport lunar ${f.month} — ${practiceName}\n\n` +
    `Programări: ${f.appointments} (neprezentări: ${f.noShow}, anulate: ${f.cancelled})\n` +
    `Facturi emise: ${f.invoicesIssued} — total ${ron(f.issuedCents)}\n` +
    `Încasat: ${ron(f.paidCents)}\n\n` +
    `Detalii complete: secțiunea Rapoarte din aplicație.\n` +
    `Mesaj generat automat de NeuralMed.`
  );
}

export async function runMonthlyReport(
  now: Date = new Date(),
  opts: { sender?: EmailSender; practiceIds?: string[] } = {},
): Promise<{ emailed: number }> {
  // The PREVIOUS month, whole.
  const monthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const rows = await db1
    .select({ id: practices.id, name: practices.name })
    .from(practices)
    .where(notReceptionTestPractice);
  const targets = opts.practiceIds
    ? rows.filter((r) => opts.practiceIds?.includes(r.id))
    : rows;

  let emailed = 0;
  for (const p of targets) {
    try {
      const figures = await monthlyFigures(p.id, monthStart);
      const sent = await sendPracticeAdminEmail(
        p.id,
        `NeuralMed — raport lunar ${figures.month}`,
        monthlyEmailBody(p.name, figures),
        opts.sender ?? sendViaResend,
      );
      if (sent) emailed++;
    } catch (err) {
      console.error(
        `[monthly-report] failed for practice ${p.id}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return { emailed };
}

export const monthlyReport = inngest.createFunction(
  { id: "monthly-report", triggers: [{ cron: "0 6 1 * *" }] }, // 1st, 06:00
  async ({ step }) => {
    const result = await step.run("monthly-report", () => runMonthlyReport());
    return { ok: true, ...result };
  },
);
