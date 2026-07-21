import "server-only";

import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { assistantClinicalContext } from "@/features/assistant/server/clinicalContext";
import { listInvoices } from "@/features/billing/server/invoiceViews";
import { getReviewQueueForContext } from "@/features/scribe/server/queue";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, visitTypes } from "@/lib/db/tier1/schema";

// Assistant read toolset (TASK-100, spec §3.2). Every tool is
// context-explicit and physician-scoped STRUCTURALLY: tier1 reads filter on
// ctx.memberId; tier2 reads run through the audited session layer under the
// physician's RLS. The agent physically cannot widen this — no prompt
// reaches the scoping.

const DAY_MS = 86_400_000;

// --- getSchedule -----------------------------------------------------------

export type ScheduleItem = {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  visitTypeName: string;
  patientName: string | null;
  status: string;
};

export async function getSchedule(
  ctx: PracticeContext,
  input: { fromIso?: string; days?: number },
): Promise<{ items: ScheduleItem[] }> {
  const from = input.fromIso ? new Date(input.fromIso) : new Date();
  from.setHours(0, 0, 0, 0);
  const days = Math.min(Math.max(input.days ?? 1, 1), 14);
  const to = new Date(from.getTime() + days * DAY_MS);

  const rows = await db1
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      status: appointments.status,
      patientRef: appointments.patientRef,
      visitTypeName: visitTypes.name,
    })
    .from(appointments)
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId), // own schedule only
        gte(appointments.startsAt, from),
        lte(appointments.startsAt, to),
        inArray(appointments.status, ["booked", "confirmed", "completed"]),
      ),
    )
    .orderBy(appointments.startsAt);

  // Patient display names: one tier2 lookup for the page of refs.
  const refs = [...new Set(rows.map((r) => r.patientRef))];
  const names = refs.length
    ? await runWithAuditedPracticeContext(
        ctx,
        { action: "patient.read", resourceTable: "tier2.patients" },
        async (tx) =>
          (await tx.execute(sql`
            select id, full_name from tier2.patients
            where id in (${sql.join(refs.map((r) => sql`${r}`), sql`, `)})
          `)) as unknown as { id: string; full_name: string }[],
      )
    : [];
  const nameByRef = new Map(names.map((n) => [n.id, n.full_name]));

  return {
    items: rows.map((r) => ({
      appointmentId: r.id,
      startsAt: new Date(r.startsAt).toISOString(),
      endsAt: new Date(r.endsAt).toISOString(),
      visitTypeName: r.visitTypeName,
      patientName: nameByRef.get(r.patientRef) ?? null,
      status: r.status,
    })),
  };
}

// --- patient resolution + summary/history ---------------------------------

// Resolve a spoken/typed name among the physician's OWN patients (patients
// with at least one visit under this physician). Returns candidates so the
// agent can disambiguate rather than guess.
export async function findOwnPatient(
  ctx: PracticeContext,
  name: string,
): Promise<{ candidates: { id: string; fullName: string; lastVisit: string }[] }> {
  const pattern = `%${name.trim()}%`;
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select p.id, p.full_name, max(coalesce(v.started_at, v.created_at)) as last_visit
        from tier2.patients p
        join tier2.visits v on v.patient_id = p.id
        where v.physician_id = ${ctx.memberId}
          and p.full_name ilike ${pattern}
        group by p.id, p.full_name
        order by last_visit desc
        limit 5
      `)) as unknown as { id: string; full_name: string; last_visit: string | Date }[],
  );
  return {
    candidates: rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      lastVisit: new Date(r.last_visit).toISOString(),
    })),
  };
}

export async function getPatientSummary(
  ctx: PracticeContext,
  input: { name: string },
): Promise<
  | { kind: "summary"; context: NonNullable<Awaited<ReturnType<typeof assistantClinicalContext>>> }
  | { kind: "ambiguous"; candidates: { fullName: string; lastVisit: string }[] }
  | { kind: "not_found" }
> {
  const { candidates } = await findOwnPatient(ctx, input.name);
  if (candidates.length === 0) return { kind: "not_found" };
  if (candidates.length > 1) {
    return {
      kind: "ambiguous",
      candidates: candidates.map((c) => ({ fullName: c.fullName, lastVisit: c.lastVisit })),
    };
  }
  const context = await assistantClinicalContext(ctx, candidates[0].id, {
    visitLimit: 1,
  });
  return context ? { kind: "summary", context } : { kind: "not_found" };
}

export async function getPatientHistory(
  ctx: PracticeContext,
  input: { name: string; limit?: number },
): Promise<Awaited<ReturnType<typeof getPatientSummary>>> {
  const { candidates } = await findOwnPatient(ctx, input.name);
  if (candidates.length === 0) return { kind: "not_found" };
  if (candidates.length > 1) {
    return {
      kind: "ambiguous",
      candidates: candidates.map((c) => ({ fullName: c.fullName, lastVisit: c.lastVisit })),
    };
  }
  const context = await assistantClinicalContext(ctx, candidates[0].id, {
    visitLimit: Math.min(Math.max(input.limit ?? 5, 1), 20),
  });
  return context ? { kind: "summary", context } : { kind: "not_found" };
}

// --- follow-ups + recall ---------------------------------------------------

export async function getFollowupsDue(
  ctx: PracticeContext,
): Promise<{ items: { followupId: string; patientName: string; status: string; scheduledAt: string }[] }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "followup.read", resourceTable: "tier2.followups" },
    async (tx) =>
      (await tx.execute(sql`
        select f.id, f.status, f.scheduled_at, p.full_name
        from tier2.followups f
        join tier2.patients p on p.id = f.patient_id
        where f.physician_id = ${ctx.memberId}
          and f.status in ('scheduled', 'sent', 'responded', 'escalated')
        order by f.scheduled_at asc
        limit 25
      `)) as unknown as {
        id: string;
        status: string;
        scheduled_at: string | Date;
        full_name: string;
      }[],
  );
  return {
    items: rows.map((r) => ({
      followupId: r.id,
      patientName: r.full_name,
      status: r.status,
      scheduledAt: new Date(r.scheduled_at).toISOString(),
    })),
  };
}

export async function getRecallList(
  ctx: PracticeContext,
  input: { months?: number },
): Promise<{ items: { patientName: string; lastVisit: string; monthsAgo: number }[] }> {
  const months = Math.min(Math.max(input.months ?? 6, 1), 36);
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select p.full_name, max(coalesce(v.started_at, v.created_at)) as last_visit
        from tier2.patients p
        join tier2.visits v on v.patient_id = p.id
        where v.physician_id = ${ctx.memberId}
        group by p.id, p.full_name
        having max(coalesce(v.started_at, v.created_at)) < now() - (${months} || ' months')::interval
        order by last_visit asc
        limit 50
      `)) as unknown as { full_name: string; last_visit: string | Date }[],
  );
  const now = Date.now();
  return {
    items: rows.map((r) => {
      const last = new Date(r.last_visit);
      return {
        patientName: r.full_name,
        lastVisit: last.toISOString(),
        monthsAgo: Math.floor((now - last.getTime()) / (30 * DAY_MS)),
      };
    }),
  };
}

// --- billing / reviews / activity ------------------------------------------

export async function getBillingStatus(
  ctx: PracticeContext,
): Promise<{
  outstandingCents: number;
  outstandingCount: number;
  draftCount: number;
  currency: string;
}> {
  // Own-appointment subset, same scope as the invoicing UI (TASK-067).
  const rows = await listInvoices(ctx.practiceId, {
    isAdmin: false,
    physicianId: ctx.memberId,
  });
  const outstanding = rows.filter((r) => r.status === "issued");
  return {
    outstandingCents: outstanding.reduce((sum, r) => sum + r.totalCents, 0),
    outstandingCount: outstanding.length,
    draftCount: rows.filter((r) => r.status === "draft").length,
    currency: rows[0]?.currency ?? "RON",
  };
}

export async function getPendingReviews(
  ctx: PracticeContext,
): Promise<{ items: { visitId: string; patientName: string; formName: string; draftReadyAt: string }[] }> {
  const { items } = await getReviewQueueForContext(ctx); // already physician-scoped
  return { items };
}

export async function getMyActivityStats(
  ctx: PracticeContext,
): Promise<{ confirmedThisMonth: number; pendingReviews: number; prescriptionsThisMonth: number }> {
  const stats = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) => {
      const [row] = (await tx.execute(sql`
        select
          (select count(*) from tier2.visits
            where physician_id = ${ctx.memberId} and status = 'confirmed'
              and coalesce(started_at, created_at) >= date_trunc('month', now()))::int as confirmed,
          (select count(*) from tier2.visits
            where physician_id = ${ctx.memberId} and status = 'draft_ready')::int as pending,
          (select count(*) from tier2.prescriptions
            where physician_id = ${ctx.memberId}
              and created_at >= date_trunc('month', now()))::int as rx
      `)) as unknown as { confirmed: number; pending: number; rx: number }[];
      return row;
    },
  );
  return {
    confirmedThisMonth: stats.confirmed,
    pendingReviews: stats.pending,
    prescriptionsThisMonth: stats.rx,
  };
}

// --- dispatch --------------------------------------------------------------

// The agent's tool loop calls this; unknown tools are a hard error (the tool
// list and this map must stay in lockstep).
export async function executeReadTool(
  ctx: PracticeContext,
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "getSchedule":
      return getSchedule(ctx, input as { fromIso?: string; days?: number });
    case "getPatientSummary":
      return getPatientSummary(ctx, input as { name: string });
    case "getPatientHistory":
      return getPatientHistory(ctx, input as { name: string; limit?: number });
    case "getFollowupsDue":
      return getFollowupsDue(ctx);
    case "getRecallList":
      return getRecallList(ctx, input as { months?: number });
    case "getBillingStatus":
      return getBillingStatus(ctx);
    case "getPendingReviews":
      return getPendingReviews(ctx);
    case "getMyActivityStats":
      return getMyActivityStats(ctx);
    default:
      throw new Error(`unknown read tool: ${name}`);
  }
}
