import "server-only";

import { sql } from "drizzle-orm";

import { getRecallList } from "@/features/assistant/server/tools.read";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, visitTypes } from "@/lib/db/tier1/schema";
import { and, eq, inArray } from "drizzle-orm";

// Clinical reports (TASK-069, reports-and-notifications §2.1). THE rule:
// clinical reports are scoped to the TREATING PHYSICIAN — always
// ctx.memberId, never widened, not even for an admin (clinical
// responsibility is individual). Every function here takes the caller's own
// context and filters physician_id = ctx.memberId on top of RLS.

export type Period = { fromIso: string; toIso: string };

function periodDates(period: Period): { from: Date; to: Date } {
  return { from: new Date(period.fromIso), to: new Date(period.toIso) };
}

// --- 2.1 Own clinical activity ---------------------------------------------

export type ClinicalActivity = {
  totalVisits: number;
  confirmedVisits: number;
  manualVisits: number;
  avgDocumentationMin: number | null; // visit start → note confirmed
  byVisitType: { visitTypeName: string; visits: number }[];
};

export async function clinicalActivity(
  ctx: PracticeContext,
  period: Period,
): Promise<ClinicalActivity> {
  const { from, to } = periodDates(period);
  const stats = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) => {
      const [agg] = (await tx.execute(sql`
        select
          count(*)::int as total,
          count(*) filter (where v.status = 'confirmed')::int as confirmed,
          count(*) filter (where v.status = 'manual')::int as manual,
          avg(extract(epoch from (n.confirmed_at - v.started_at)) / 60)
            filter (where n.confirmed_at is not null and v.started_at is not null)
            as avg_min
        from tier2.visits v
        left join tier2.notes n on n.visit_id = v.id
        where v.physician_id = ${ctx.memberId}
          and coalesce(v.started_at, v.created_at) between ${from.toISOString()}::timestamptz
                                                       and ${to.toISOString()}::timestamptz
      `)) as unknown as {
        total: number;
        confirmed: number;
        manual: number;
        avg_min: string | null;
      }[];
      const byAppointment = (await tx.execute(sql`
        select v.appointment_id, count(*)::int as visits
        from tier2.visits v
        where v.physician_id = ${ctx.memberId}
          and v.appointment_id is not null
          and coalesce(v.started_at, v.created_at) between ${from.toISOString()}::timestamptz
                                                       and ${to.toISOString()}::timestamptz
        group by v.appointment_id
      `)) as unknown as { appointment_id: string; visits: number }[];
      return { agg, byAppointment };
    },
  );

  // Visit-type names live in tier1, via the appointment linkage.
  const apptIds = stats.byAppointment.map((r) => r.appointment_id);
  const typeRows = apptIds.length
    ? await db1
        .select({ appointmentId: appointments.id, name: visitTypes.name })
        .from(appointments)
        .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
        .where(
          and(
            eq(appointments.practiceId, ctx.practiceId),
            inArray(appointments.id, apptIds),
          ),
        )
    : [];
  const nameByAppt = new Map(typeRows.map((r) => [r.appointmentId, r.name]));
  const byType = new Map<string, number>();
  for (const row of stats.byAppointment) {
    const name = nameByAppt.get(row.appointment_id) ?? "Fără tip (walk-in)";
    byType.set(name, (byType.get(name) ?? 0) + row.visits);
  }

  return {
    totalVisits: stats.agg.total,
    confirmedVisits: stats.agg.confirmed,
    manualVisits: stats.agg.manual,
    avgDocumentationMin:
      stats.agg.avg_min === null ? null : Math.round(Number(stats.agg.avg_min) * 10) / 10,
    byVisitType: [...byType.entries()]
      .map(([visitTypeName, visits]) => ({ visitTypeName, visits }))
      .sort((a, b) => b.visits - a.visits),
  };
}

// --- 2.1 Chronic patients / recall ------------------------------------------

export type RecallRow = { patientName: string; lastVisit: string; monthsAgo: number };

export async function recallReport(
  ctx: PracticeContext,
  months: number,
): Promise<RecallRow[]> {
  // Same own-patient scoping as the assistant tool — one implementation.
  const { items } = await getRecallList(ctx, { months });
  return items;
}

// --- 2.1 Prescriptions issued -----------------------------------------------

export type PrescriptionRow = {
  date: string;
  patientName: string;
  drugs: string; // "Bisoprolol 5mg; Aspenter 75mg"
  lineCount: number;
};

export async function prescriptionsReport(
  ctx: PracticeContext,
  period: Period,
): Promise<PrescriptionRow[]> {
  const { from, to } = periodDates(period);
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "prescription.read", resourceTable: "tier2.prescriptions" },
    async (tx) =>
      // W5-c: lines are rows now (tier2.prescription_line). Aggregating in SQL
      // keeps this a single query for the whole export period, as the jsonb
      // column it replaces was.
      (await tx.execute(sql`
        select p.created_at, pt.full_name,
               coalesce(
                 (select jsonb_agg(jsonb_build_object(
                     'drug', pl.commercial_name, 'dose', pl.dose)
                     order by pl.line_no)
                  from tier2.prescription_line pl
                  where pl.prescription_id = p.id),
                 '[]'::jsonb
               ) as lines
        from tier2.prescriptions p
        join tier2.patients pt on pt.id = p.patient_id
        where p.physician_id = ${ctx.memberId}
          and p.created_at between ${from.toISOString()}::timestamptz
                               and ${to.toISOString()}::timestamptz
        order by p.created_at desc
      `)) as unknown as {
        created_at: string | Date;
        full_name: string;
        lines: { drug: string; dose: string | null }[];
      }[],
  );
  return rows.map((r) => {
    const lines = Array.isArray(r.lines) ? r.lines : [];
    return {
      date: new Date(r.created_at).toISOString(),
      patientName: r.full_name,
      drugs: lines.map((l) => [l.drug, l.dose].filter(Boolean).join(" ")).join("; "),
      lineCount: lines.length,
    };
  });
}

// --- 2.1 AI extraction quality (FR-014 — the primary metric) ----------------

// Thresholds (documented, not magic): unchanged = zero aggregate edit
// distance; significantly edited = distance > 30% of the AI text length.
const SIGNIFICANT_EDIT_RATIO = 0.3;

export type ExtractionQuality = {
  drafts: number;
  unchangedPct: number | null;
  lightlyEditedPct: number | null;
  significantlyEditedPct: number | null;
  rows: { date: string; distance: number; aiLength: number; ratio: number }[];
};

export async function extractionQuality(
  ctx: PracticeContext,
  period: Period,
): Promise<ExtractionQuality> {
  const { from, to } = periodDates(period);
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "draft.read", resourceTable: "tier2.note_drafts" },
    async (tx) =>
      (await tx.execute(sql`
        select d.edit_distance, coalesce(v.started_at, v.created_at) as at
        from tier2.note_drafts d
        join tier2.visits v on v.id = d.visit_id
        where v.physician_id = ${ctx.memberId}
          and v.status = 'confirmed'
          and d.edit_distance is not null
          and coalesce(v.started_at, v.created_at) between ${from.toISOString()}::timestamptz
                                                       and ${to.toISOString()}::timestamptz
        order by at desc
      `)) as unknown as {
        edit_distance: { aggregate?: { distance?: number; aiLength?: number } };
        at: string | Date;
      }[],
  );

  const scored = rows.flatMap((r) => {
    const agg = r.edit_distance?.aggregate;
    if (!agg || typeof agg.distance !== "number") return [];
    const aiLength = agg.aiLength ?? 0;
    return [
      {
        date: new Date(r.at).toISOString(),
        distance: agg.distance,
        aiLength,
        ratio: aiLength > 0 ? agg.distance / aiLength : agg.distance > 0 ? 1 : 0,
      },
    ];
  });
  const n = scored.length;
  const pct = (count: number) => (n === 0 ? null : Math.round((count / n) * 1000) / 10);
  const unchanged = scored.filter((s) => s.distance === 0).length;
  const significant = scored.filter((s) => s.ratio > SIGNIFICANT_EDIT_RATIO).length;

  return {
    drafts: n,
    unchangedPct: pct(unchanged),
    significantlyEditedPct: pct(significant),
    lightlyEditedPct: pct(n - unchanged - significant),
    rows: scored,
  };
}
