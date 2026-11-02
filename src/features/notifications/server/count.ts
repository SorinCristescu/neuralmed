import "server-only";

import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";

import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";
import { EVENT_WINDOW_DAYS } from "@/features/notifications/server/center";
import { waitingForMe } from "@/features/telemedicine/server/live";
import { reportsAwaitingCabinet } from "@/features/telemedicine/server/reports";
import { teleconsultWaitingItemId } from "@/features/notifications/center";
import {
  NOTIFICATION_META,
  NOTIFICATION_TYPES,
  type NotificationPrefs,
  type NotificationType,
} from "@/features/notifications/types";

// Badge count for the header bell. Answers the same question as
// getNotifications() but pays a fraction of the price: the full aggregator
// costs two audited tier2 transactions (the review queue JOINs tier2.patients
// for display names) plus a tier1 form-name lookup, plus — for upcoming
// appointments — a third audited tier2 batch for patient names. None of that
// is needed to render a number.
//
// Here: ONE audited tier2 transaction with ONE statement over the sources'
// ids, reading no PHI columns, plus one unaudited tier1 id list. Preference filtering happens in code, identically to the
// aggregator, so the two cannot disagree about which types count.

export async function countNotificationsForContext(
  ctx: PracticeContext,
  prefs: NotificationPrefs,
  now: Date = new Date(),
): Promise<number> {
  // Upcoming appointments live in tier1 (non-PHI): their ids only, so the
  // read marks below can apply to them like to everything else.
  const upcoming: string[] = [];
  if (prefs.appointment_upcoming.inApp) {
    const until = new Date(now.getTime() + prefs.appointment_upcoming.leadMinutes * 60_000);
    const rows = await db1
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.practiceId, ctx.practiceId),
          inArray(appointments.status, ["booked", "confirmed"]),
          // Strictly ahead and within the lead window — the same boundary
          // isUpcoming applies on the aggregator side.
          gt(appointments.startsAt, now),
          lte(appointments.startsAt, until),
          // Physicians see only their own; everyone else keeps the whole day.
          ...(isPhysician(ctx) ? [eq(appointments.physicianId, ctx.memberId)] : []),
        ),
      );
    for (const r of rows) upcoming.push(`appt:${r.id}`);
  }

  // A Teleconsultație's waiting room (#253): tier1 like the above.
  const waiting = prefs.teleconsult_waiting.inApp
    ? (await waitingForMe(ctx, now).catch(() => [])).map(teleconsultWaitingItemId)
    : [];
  const reports = prefs.teleconsult_report.inApp
    ? (await reportsAwaitingCabinet(ctx).catch(() => [])).map((r) => `tele-report:${r.appointmentId}`)
    : [];

  const since = new Date(now.getTime() - EVENT_WINDOW_DAYS * 86_400_000).toISOString();
  const high = NOTIFICATION_TYPES.filter((t) => NOTIFICATION_META[t].priority === "high");

  // Per-type counts (not a single total) because each type carries its own
  // inApp preference. Every item gets the id the aggregator gives it, and an
  // item counts while unread (0142, #180) — or while open, when it is urgent.
  const rows = await runWithAuditedPracticeContext(
    ctx,
    // Spans tasks, visits, messages, events and reads: no single resourceTable.
    { action: "notification.read" },
    async (tx) =>
      (await tx.execute(sql`
        with items (k, item_id) as (
          select source, id::text
            from tier2.tasks
           where status = 'open'
          union all
          select 'draft_ready', 'draft:' || id
            from tier2.visits
           where practice_id = ${ctx.practiceId}
             and physician_id = ${ctx.memberId}
             and status = 'draft_ready'
          union all
          -- One per thread with an unread Mesaj (#90), keyed on its last Mesaj.
          -- RLS (0125) answers nothing to anyone but the Recepție and the Admini.
          select 'patient_message',
                 'msg:' || patient_id || ':' || floor(extract(epoch from max(created_at)) * 1000)::bigint
            from tier2.patient_messages
           group by patient_id
          having count(*) filter (where author = 'patient' and read_at is null) > 0
          union all
          select case when kind = 'form_completed' then 'form_completed' else 'portal_appointment' end,
                 'event:' || id
            from tier2.notification_events
           where created_at >= ${since}::timestamptz
          union all
          select 'appointment_upcoming', unnest(${textArray(upcoming)})
          union all
          select 'teleconsult_waiting', unnest(${textArray(waiting)})
          union all
          select 'teleconsult_report', unnest(${textArray(reports)})
        )
        select k, count(*)::int as n
          from items i
         where k = any(${textArray(high)})
            or not exists (select 1 from tier2.notification_reads r where r.item_id = i.item_id)
         group by k
      `)) as unknown as { k: NotificationType; n: number }[],
  );

  let total = 0;
  for (const row of rows) {
    // An unknown future source counts rather than vanishes — same posture as
    // the aggregator, so a missing label never hides work.
    if (prefs[row.k]?.inApp !== false) total += row.n;
  }
  return total;
}

function textArray(values: string[]) {
  return values.length === 0
    ? sql`ARRAY[]::text[]`
    : sql`ARRAY[${sql.join(
        values.map((v) => sql`${v}`),
        sql`, `,
      )}]::text[]`;
}
