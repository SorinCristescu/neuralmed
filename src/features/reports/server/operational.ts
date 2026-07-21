import "server-only";

import { and, eq, gte, lte } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members } from "@/lib/db/tier1/schema";
import type { Period } from "@/features/reports/server/reports";

// Operational reports (TASK-070, §2.2) — Assistant/Admin/Physician,
// AGGREGATE ONLY, zero clinical content: counts, rates, and channel mixes
// from tier1 plus content-free counts over tier2.conversations.

// --- Scheduling: volume, no-show rate, channel mix --------------------------

export type SchedulingReport = {
  total: number;
  noShow: number;
  noShowRatePct: number | null;
  cancelled: number;
  byChannel: { channel: string; count: number }[];
};

export async function schedulingReport(
  ctx: PracticeContext,
  period: Period,
): Promise<SchedulingReport> {
  const rows = await db1
    .select({ status: appointments.status, channel: appointments.channel })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        gte(appointments.startsAt, new Date(period.fromIso)),
        lte(appointments.startsAt, new Date(period.toIso)),
      ),
    );
  const total = rows.length;
  const noShow = rows.filter((r) => r.status === "no_show").length;
  const cancelled = rows.filter((r) => r.status === "cancelled").length;
  const byChannel = new Map<string, number>();
  for (const r of rows) byChannel.set(r.channel, (byChannel.get(r.channel) ?? 0) + 1);
  const decided = total - cancelled;
  return {
    total,
    noShow,
    cancelled,
    noShowRatePct: decided > 0 ? Math.round((noShow / decided) * 1000) / 10 : null,
    byChannel: [...byChannel.entries()]
      .map(([channel, count]) => ({ channel, count }))
      .sort((a, b) => b.count - a.count),
  };
}

// --- Reception: AI vs human, content-free ------------------------------------

export type ReceptionReport = {
  whatsappThreads: number;
  voiceCalls: number;
  handedOffToHuman: number; // threads the bot froze for staff
};

export async function receptionReport(
  ctx: PracticeContext,
  period: Period,
): Promise<ReceptionReport> {
  // COUNTS only — message bodies never leave tier2. The member-less system
  // context suffices (conversations RLS is practice-scoped).
  const [row] = await runWithAuditedSystemContext(
    ctx.practiceId,
    { action: "conversation.read", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
        select
          count(*) filter (where channel = 'whatsapp')::int as whatsapp,
          count(*) filter (where channel = 'voice')::int as voice,
          count(*) filter (where (state->>'botFrozen')::boolean is true)::int as frozen
        from tier2.conversations
        where practice_id = ${ctx.practiceId}
          and last_message_at between ${period.fromIso}::timestamptz
                                  and ${period.toIso}::timestamptz
      `)) as unknown as { whatsapp: number; voice: number; frozen: number }[],
  );
  return {
    whatsappThreads: row.whatsapp,
    voiceCalls: row.voice,
    handedOffToHuman: row.frozen,
  };
}

// --- Calendar utilization per physician --------------------------------------

export type UtilizationRow = {
  physicianName: string;
  specialty: string | null;
  appointments: number;
  bookedHours: number;
};

export async function utilizationReport(
  ctx: PracticeContext,
  period: Period,
): Promise<UtilizationRow[]> {
  // ponytail: booked-hours per physician (sum of appointment durations) —
  // true slot-utilization (booked vs available) needs the availability
  // engine's day-by-day expansion; add when a clinic asks for percentages.
  const rows = (await db1.execute(sql`
    select m.display_name, m.specialty,
           count(a.id)::int as appts,
           coalesce(sum(extract(epoch from (a.ends_at - a.starts_at)) / 3600), 0) as hours
    from tier1.members m
    left join tier1.appointments a
      on a.physician_id = m.id
     and a.practice_id = m.practice_id
     and a.status in ('booked', 'confirmed', 'completed')
     and a.starts_at between ${period.fromIso}::timestamptz and ${period.toIso}::timestamptz
    where m.practice_id = ${ctx.practiceId} and m.role = 'physician'
    group by m.id, m.display_name, m.specialty
    order by appts desc
  `)) as unknown as {
    display_name: string;
    specialty: string | null;
    appts: number;
    hours: string;
  }[];
  return rows.map((r) => ({
    physicianName: r.display_name,
    specialty: r.specialty,
    appointments: r.appts,
    bookedHours: Math.round(Number(r.hours) * 10) / 10,
  }));
}

// --- Team activity (Admin, CSV): the per-user action log ---------------------

export type TeamActivityRow = {
  at: string;
  memberName: string;
  action: string;
  resourceTable: string | null;
};

export async function teamActivityReport(
  ctx: PracticeContext,
  period: Period,
  limit = 2000,
): Promise<TeamActivityRow[]> {
  // audit.access_log via the 0038 read-only grant; practice-filtered here.
  const rows = (await db1.execute(sql`
    select a.at, a.actor_member_id, a.action, a.resource_table
    from audit.access_log a
    where a.practice_id = ${ctx.practiceId}
      and a.at between ${period.fromIso}::timestamptz and ${period.toIso}::timestamptz
      and a.actor_member_id is not null
    order by a.at desc
    limit ${limit}
  `)) as unknown as {
    at: string | Date;
    actor_member_id: string;
    action: string;
    resource_table: string | null;
  }[];

  const memberRows = await db1
    .select({ id: members.id, name: members.displayName })
    .from(members)
    .where(eq(members.practiceId, ctx.practiceId));
  const nameById = new Map(memberRows.map((m) => [m.id, m.name]));

  return rows.map((r) => ({
    at: new Date(r.at).toISOString(),
    memberName: nameById.get(r.actor_member_id) ?? "necunoscut",
    action: r.action,
    resourceTable: r.resource_table,
  }));
}
