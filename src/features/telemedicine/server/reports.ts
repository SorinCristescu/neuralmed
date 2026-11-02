import "server-only";

import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { ownPortalAppointment } from "@/features/portal/server/appointments";
import { realPracticeIdsSql } from "@/features/platform/realPractices";
import type { Outcome } from "@/features/telemedicine/outcome";
import {
  canReportNotHeld,
  isReportReason,
  type ReportDecision,
  type ReportReason,
} from "@/features/telemedicine/reports";
import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { isDemo } from "@/lib/demo/mode";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  members,
  practices,
  teleconsultOutcomes,
  teleconsultReports,
  teleconsultSessions,
} from "@/lib/db/tier1/schema";

// «Nu s-a ținut» (#256, Q-B9, Q-E2) and the call quality the Platform sees
// (Q-E1). All tier1: who, when, the milestones and short notes, no clinical
// data. The patient reports within 24 h of a Teleconsultație marked held; the
// cabinet (its Admin or the appointment's doctor) gives its version; the
// Platform decides. Faza B attaches the money to the decision.

type Result = { ok: true } | { ok: false; message: string };

const clean = (s: string | null | undefined, max: number) => {
  const t = s?.trim();
  return t ? t.slice(0, max) : null;
};

/** The facts of the call, for whoever weighs the report: no content. */
export type CallFacts = {
  outcome: Outcome | null;
  doctorJoinedAt: string | null;
  admittedAt: string | null;
  endedAt: string | null;
  /** From admission to the end, in minutes. */
  minutes: number | null;
  incidents: number;
  connectionLost: number;
};

async function callFacts(appointmentId: string): Promise<CallFacts> {
  const [s] = await db1.select().from(teleconsultSessions).where(eq(teleconsultSessions.appointmentId, appointmentId));
  const [o] = await db1.select({ outcome: teleconsultOutcomes.outcome }).from(teleconsultOutcomes).where(eq(teleconsultOutcomes.appointmentId, appointmentId));
  const raw = s?.incidents;
  const incidents = (Array.isArray(raw) ? (raw as { kind: string }[]) : []).filter((i) => i.kind !== "reconnected");
  return {
    outcome: (o?.outcome as Outcome | undefined) ?? null,
    doctorJoinedAt: s?.doctorJoinedAt?.toISOString() ?? null,
    admittedAt: s?.admittedAt?.toISOString() ?? null,
    endedAt: s?.endedAt?.toISOString() ?? null,
    minutes: s?.admittedAt && s.endedAt ? Math.round((s.endedAt.getTime() - s.admittedAt.getTime()) / 60_000) : null,
    incidents: incidents.length,
    connectionLost: incidents.filter((i) => i.kind === "connection_lost").length,
  };
}

// ── The patient ───────────────────────────────────────────────────────────

export type MyReport = {
  reason: ReportReason;
  reportedAt: string;
  decision: ReportDecision | null;
  decisionNote: string | null;
};

/** Whether the account may report this Teleconsultație now, and its report if it did. */
export async function myReportState(
  ctx: PatientPortalContext,
  appointmentId: string,
  now: Date = new Date(),
): Promise<{ canReport: boolean; report: MyReport | null } | null> {
  const appt = await ownPortalAppointment(ctx, appointmentId);
  if (!appt || appt.modality !== "video") return null;
  const [r] = await db1.select().from(teleconsultReports).where(eq(teleconsultReports.appointmentId, appointmentId));
  if (r) {
    return {
      canReport: false,
      report: {
        reason: r.reason as ReportReason,
        reportedAt: r.reportedAt.toISOString(),
        decision: (r.decision as ReportDecision | null) ?? null,
        decisionNote: r.decisionNote,
      },
    };
  }
  const [o] = await db1
    .select({ outcome: teleconsultOutcomes.outcome, decidedAt: teleconsultOutcomes.decidedAt })
    .from(teleconsultOutcomes)
    .where(eq(teleconsultOutcomes.appointmentId, appointmentId));
  return { canReport: canReportNotHeld(o ? { outcome: o.outcome as Outcome, decidedAt: o.decidedAt } : null, now), report: null };
}

export async function reportNotHeld(
  ctx: PatientPortalContext,
  appointmentId: string,
  input: { reason: string; note?: string | null },
  now: Date = new Date(),
): Promise<Result> {
  if (!isReportReason(input.reason)) return { ok: false, message: "Alegeți motivul." };
  const state = await myReportState(ctx, appointmentId, now);
  if (!state) return { ok: false, message: "Programarea nu a fost găsită." };
  if (state.report) return { ok: false, message: "Ați semnalat deja această teleconsultație." };
  if (!state.canReport) return { ok: false, message: "Semnalarea se poate face în 24 de ore de la teleconsultație." };
  const appt = await ownPortalAppointment(ctx, appointmentId);
  const [inserted] = await db1
    .insert(teleconsultReports)
    .values({
      appointmentId,
      practiceId: appt!.practiceId,
      reason: input.reason,
      patientNote: clean(input.note, 500),
      reportedBy: ctx.clerkUserId,
      reportedAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: teleconsultReports.appointmentId });
  return inserted ? { ok: true } : { ok: false, message: "Ați semnalat deja această teleconsultație." };
}

// ── The cabinet ───────────────────────────────────────────────────────────

/** Its Admin, or the appointment's doctor. */
async function cabinetMayAnswer(ctx: PracticeContext, appointmentId: string): Promise<{ startsAt: Date; physicianName: string } | null> {
  const [a] = await db1
    .select({ physicianId: appointments.physicianId, startsAt: appointments.startsAt, physicianName: members.displayName })
    .from(appointments)
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .where(and(eq(appointments.id, appointmentId), eq(appointments.practiceId, ctx.practiceId)));
  if (!a) return null;
  const mine = isPhysician(ctx) && a.physicianId === ctx.memberId;
  return ctx.isAdmin || mine ? { startsAt: a.startsAt, physicianName: a.physicianName } : null;
}

export type CabinetReport = {
  appointmentId: string;
  startsAt: string;
  physicianName: string;
  reason: ReportReason;
  patientNote: string | null;
  reportedAt: string;
  cabinetVersion: string | null;
  cabinetAnsweredAt: string | null;
  decision: ReportDecision | null;
  decisionNote: string | null;
  facts: CallFacts;
};

export async function cabinetReport(ctx: PracticeContext, appointmentId: string): Promise<CabinetReport | null> {
  const appt = await cabinetMayAnswer(ctx, appointmentId);
  if (!appt) return null;
  const [r] = await db1.select().from(teleconsultReports).where(eq(teleconsultReports.appointmentId, appointmentId));
  if (!r) return null;
  return {
    appointmentId,
    startsAt: appt.startsAt.toISOString(),
    physicianName: appt.physicianName,
    reason: r.reason as ReportReason,
    patientNote: r.patientNote,
    reportedAt: r.reportedAt.toISOString(),
    cabinetVersion: r.cabinetVersion,
    cabinetAnsweredAt: r.cabinetAnsweredAt?.toISOString() ?? null,
    decision: (r.decision as ReportDecision | null) ?? null,
    decisionNote: r.decisionNote,
    facts: await callFacts(appointmentId),
  };
}

/** The cabinet's version; it may be corrected until the Platform decides. */
export async function answerReport(ctx: PracticeContext, appointmentId: string, version: string, now: Date = new Date()): Promise<Result> {
  const text = clean(version, 1000);
  if (!text) return { ok: false, message: "Scrieți versiunea cabinetului." };
  if (!(await cabinetMayAnswer(ctx, appointmentId))) return { ok: false, message: "Semnalarea nu a fost găsită." };
  const updated = await db1
    .update(teleconsultReports)
    .set({ cabinetVersion: text, cabinetAnsweredBy: ctx.memberId, cabinetAnsweredAt: now })
    .where(and(eq(teleconsultReports.appointmentId, appointmentId), eq(teleconsultReports.practiceId, ctx.practiceId), isNull(teleconsultReports.decision)))
    .returning({ id: teleconsultReports.appointmentId });
  return updated.length ? { ok: true } : { ok: false, message: "Platforma a decis deja." };
}

/** The reports the cabinet still owes an answer: the Admin sees all, a doctor their own (for the bell). */
export async function reportsAwaitingCabinet(ctx: PracticeContext): Promise<{ appointmentId: string; reportedAt: string; startsAt: string }[]> {
  if (!ctx.isAdmin && !isPhysician(ctx)) return [];
  const rows = await db1
    .select({ appointmentId: teleconsultReports.appointmentId, reportedAt: teleconsultReports.reportedAt, startsAt: appointments.startsAt })
    .from(teleconsultReports)
    .innerJoin(appointments, eq(appointments.id, teleconsultReports.appointmentId))
    .where(
      and(
        eq(teleconsultReports.practiceId, ctx.practiceId),
        isNull(teleconsultReports.cabinetAnsweredAt),
        isNull(teleconsultReports.decision),
        ...(ctx.isAdmin ? [] : [eq(appointments.physicianId, ctx.memberId)]),
      ),
    );
  return rows.map((r) => ({ appointmentId: r.appointmentId, reportedAt: r.reportedAt.toISOString(), startsAt: r.startsAt.toISOString() }));
}

// ── The Platform ──────────────────────────────────────────────────────────

export type PlatformReport = CabinetReport & { practiceName: string };

const realOnly = () => (isDemo() ? undefined : sql`${teleconsultReports.practiceId} in ${realPracticeIdsSql}`);

/** Every report, open ones first, newest first. */
export async function listReports(): Promise<PlatformReport[]> {
  const rows = await db1
    .select({ r: teleconsultReports, startsAt: appointments.startsAt, physicianName: members.displayName, practiceName: practices.name })
    .from(teleconsultReports)
    .innerJoin(appointments, eq(appointments.id, teleconsultReports.appointmentId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(practices, eq(practices.id, teleconsultReports.practiceId))
    .where(realOnly())
    .orderBy(sql`${teleconsultReports.decision} is not null`, desc(teleconsultReports.reportedAt))
    .limit(200);
  return Promise.all(
    rows.map(async ({ r, startsAt, physicianName, practiceName }) => ({
      appointmentId: r.appointmentId,
      practiceName,
      startsAt: startsAt.toISOString(),
      physicianName,
      reason: r.reason as ReportReason,
      patientNote: r.patientNote,
      reportedAt: r.reportedAt.toISOString(),
      cabinetVersion: r.cabinetVersion,
      cabinetAnsweredAt: r.cabinetAnsweredAt?.toISOString() ?? null,
      decision: (r.decision as ReportDecision | null) ?? null,
      decisionNote: r.decisionNote,
      facts: await callFacts(r.appointmentId),
    })),
  );
}

export async function decideReport(
  appointmentId: string,
  input: { decision: ReportDecision; note?: string | null },
  actorClerkId: string,
  now: Date = new Date(),
): Promise<Result> {
  const updated = await db1
    .update(teleconsultReports)
    .set({ decision: input.decision, decisionNote: clean(input.note, 500), decidedBy: actorClerkId, decidedAt: now })
    .where(and(eq(teleconsultReports.appointmentId, appointmentId), isNull(teleconsultReports.decision)))
    .returning({ id: teleconsultReports.appointmentId });
  return updated.length ? { ok: true } : { ok: false, message: "Semnalarea e deja decisă sau nu există." };
}

export type CabinetQuality = {
  practiceId: string;
  practiceName: string;
  /** Teleconsultații with an outcome in the period. */
  total: number;
  held: number;
  technical: number;
  doctorAbsent: number;
  patientAbsent: number;
  /** Average minutes from admission to the end, over the held ones. */
  avgMinutes: number | null;
  /** Held calls with at least one reconnection. */
  withIncidents: number;
  connectionLost: number;
  reports: number;
};

/** Call quality per cabinet over the last `days` days (Q-E1): counts and durations, no content. */
export async function callQuality(days = 30, now: Date = new Date()): Promise<CabinetQuality[]> {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const real = isDemo() ? sql`` : sql`and o.practice_id in ${realPracticeIdsSql}`;
  const rows = (await db1.execute(sql`
    select o.practice_id as "practiceId", p.name as "practiceName",
           count(*)::int as total,
           count(*) filter (where o.outcome in ('completed', 'converted'))::int as held,
           count(*) filter (where o.outcome = 'technical')::int as technical,
           count(*) filter (where o.outcome = 'doctor_absent')::int as "doctorAbsent",
           count(*) filter (where o.outcome = 'patient_absent')::int as "patientAbsent",
           round(avg(extract(epoch from (s.ended_at - s.admitted_at)) / 60)
                 filter (where o.outcome in ('completed', 'converted') and s.admitted_at is not null))::int as "avgMinutes",
           count(*) filter (where exists (select 1 from jsonb_array_elements(s.incidents) i where i->>'kind' = 'reconnecting'))::int as "withIncidents",
           coalesce(sum((select count(*) from jsonb_array_elements(s.incidents) i where i->>'kind' = 'connection_lost')), 0)::int as "connectionLost",
           count(r.appointment_id)::int as reports
      from tier1.teleconsult_outcomes o
      join tier1.practices p on p.id = o.practice_id
      left join lateral (
        select s.ended_at, s.admitted_at,
               case when jsonb_typeof(s.incidents) = 'array' then s.incidents else '[]'::jsonb end as incidents
          from tier1.teleconsult_sessions s where s.appointment_id = o.appointment_id
      ) s on true
      left join tier1.teleconsult_reports r on r.appointment_id = o.appointment_id
     where o.decided_at >= ${since}::timestamptz ${real}
     group by o.practice_id, p.name
     order by total desc
  `)) as unknown as CabinetQuality[];
  return rows;
}
