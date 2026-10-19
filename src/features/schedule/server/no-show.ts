import "server-only";

import { and, eq, inArray, lte, sql } from "drizzle-orm";

import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";

// No-show marking. An appointment still BOOKED (never confirmed — not by the
// patient's WhatsApp reply, not by reception's "Confirmă") whose start time
// has passed becomes no_show: the patient did not confirm and did not come.
// The calendar keeps its orange border and the dialog offers no actions.
//
// Two guards:
//   · only `booked` moves. A confirmed patient who is late is still expected,
//     and completed/cancelled appointments are already decided;
//   · an appointment whose consultation was already started (a non-aborted
//     tier2 visit linked to it) is NOT a no-show, even if nobody confirmed it
//     — the patient is in the room.
//
// A patient who turns up after being marked still gets seen: starting the
// consultation links to a no_show appointment and completing it moves it to
// completed (scribe/server/capture.ts).

export async function markNoShows(
  now: Date = new Date(),
  opts: { practiceIds?: string[] } = {},
): Promise<{ marked: number }> {
  const due = await db1
    .select({ id: appointments.id, practiceId: appointments.practiceId })
    .from(appointments)
    .where(
      and(
        eq(appointments.status, "booked"),
        lte(appointments.startsAt, now),
        opts.practiceIds ? inArray(appointments.practiceId, opts.practiceIds) : undefined,
      ),
    );
  if (due.length === 0) return { marked: 0 };

  const byPractice = new Map<string, string[]>();
  for (const a of due) {
    byPractice.set(a.practiceId, [...(byPractice.get(a.practiceId) ?? []), a.id]);
  }

  let marked = 0;
  for (const [practiceId, ids] of byPractice) {
    let seen: Set<string>;
    try {
      const rows = await runWithAuditedSystemContext(
        practiceId,
        { action: "visit.read", resourceTable: "tier2.visits" },
        async (tx) =>
          (await tx.execute(sql`
            select distinct appointment_id from tier2.visits
            where practice_id = ${practiceId}
              and status <> 'aborted'
              and appointment_id = any(ARRAY[${sql.join(
                ids.map((i) => sql`${i}`),
                sql`, `,
              )}]::uuid[])
          `)) as unknown as { appointment_id: string }[],
      );
      seen = new Set(rows.map((r) => r.appointment_id));
    } catch (err) {
      // Without the visit check a patient in the room could be marked absent;
      // skip the practice this round rather than guess.
      console.error(
        `[no-show] visit check failed for practice ${practiceId}:`,
        err instanceof Error ? err.message : err,
      );
      continue;
    }

    const toMark = ids.filter((id) => !seen.has(id));
    if (toMark.length === 0) continue;
    const updated = await db1
      .update(appointments)
      .set({ status: "no_show", updatedAt: new Date() })
      .where(
        and(
          inArray(appointments.id, toMark),
          eq(appointments.status, "booked"),
        ),
      )
      .returning({ id: appointments.id });
    marked += updated.length;
  }
  return { marked };
}
