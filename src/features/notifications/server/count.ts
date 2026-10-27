import "server-only";

import { and, count, eq, gt, inArray, lte, sql } from "drizzle-orm";

import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";
import type {
  NotificationPrefs,
  NotificationType,
} from "@/features/notifications/types";

// Badge count for the header bell. Answers the same question as
// getNotifications() but pays a fraction of the price: the full aggregator
// costs two audited tier2 transactions (the review queue JOINs tier2.patients
// for display names) plus a tier1 form-name lookup, plus — for upcoming
// appointments — a third audited tier2 batch for patient names. None of that
// is needed to render a number.
//
// Here: ONE audited tier2 transaction with ONE statement over three indexed
// aggregates, reading no PHI columns and joining nothing, plus one unaudited
// tier1 count. Preference filtering happens in code, identically to the
// aggregator, so the two cannot disagree about which types count.

export async function countNotificationsForContext(
  ctx: PracticeContext,
  prefs: NotificationPrefs,
  now: Date = new Date(),
): Promise<number> {
  // Per-source counts (not a single total) because each source carries its
  // own inApp preference. draft_ready rides along in the same statement.
  const rows = await runWithAuditedPracticeContext(
    ctx,
    // Spans tier2.tasks and tier2.visits, so no single resourceTable applies.
    { action: "notification.read" },
    async (tx) =>
      (await tx.execute(sql`
        select source as k, count(*)::int as n
          from tier2.tasks
         where status = 'open'
         group by source
        union all
        select 'draft_ready', count(*)::int
          from tier2.visits
         where practice_id = ${ctx.practiceId}
           and physician_id = ${ctx.memberId}
           and status = 'draft_ready'
        union all
        -- One per thread with an unread Mesaj (#90). RLS (0125) answers 0
        -- to anyone but the Recepție and the Admini.
        select 'patient_message', count(distinct patient_id)::int
          from tier2.patient_messages
         where author = 'patient'
           and read_at is null
      `)) as unknown as { k: NotificationType; n: number }[],
  );

  let total = 0;
  for (const row of rows) {
    // An unknown future source counts rather than vanishes — same posture as
    // the aggregator, so a missing label never hides work.
    if (prefs[row.k]?.inApp !== false) total += row.n;
  }

  // Upcoming appointments live in tier1 (non-PHI): no audit row, and the
  // count needs no patient identity at all.
  if (prefs.appointment_upcoming.inApp) {
    const until = new Date(
      now.getTime() + prefs.appointment_upcoming.leadMinutes * 60_000,
    );
    const [row] = await db1
      .select({ n: count() })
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
          ...(isPhysician(ctx)
            ? [eq(appointments.physicianId, ctx.memberId)]
            : []),
        ),
      );
    total += row?.n ?? 0;
  }

  return total;
}
