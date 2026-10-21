import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, platformDailyStats, practices } from "@/lib/db/tier1/schema";

import { inngest } from "./client";
import { notReceptionTestPractice } from "@/features/reception-lab/testCabinet";

// Platform nightly rollup (W5 — TASK-114). Counts ONLY cross the tier
// boundary: per practice, how many notes were confirmed on the given day.
// tier2.notes RLS is physician-scoped, so the job iterates physicians under
// reconstructed treating-physician contexts (the established cron pattern)
// and sums per practice into tier1.platform_daily_stats — which the
// platform plane may read freely (it never touches tier2).

function physicianContext(practiceId: string, physicianId: string): PracticeContext {
  return {
    practiceId,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
}

export async function runPlatformRollup(
  day?: string, // 'YYYY-MM-DD'; default = yesterday (UTC)
  opts: { practiceIds?: string[] } = {},
): Promise<{ practices: number }> {
  const target =
    day ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const practiceRows = await db1
    .select({ id: practices.id })
    .from(practices)
    .where(notReceptionTestPractice);
  const targets = opts.practiceIds
    ? practiceRows.filter((p) => opts.practiceIds?.includes(p.id))
    : practiceRows;

  let processed = 0;
  for (const practice of targets) {
    const physicians = await db1
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.practiceId, practice.id), eq(members.role, "physician")));

    let confirmedNotes = 0;
    try {
      for (const physician of physicians) {
        const rows = await runWithAuditedPracticeContext(
          physicianContext(practice.id, physician.id),
          { action: "note.read", resourceTable: "tier2.notes" },
          async (tx) =>
            (await tx.execute(sql`
              select count(*)::int as n from tier2.notes
              where physician_id = ${physician.id}
                and practice_id = ${practice.id}
                and confirmed_at >= ${target}::date
                and confirmed_at < ${target}::date + interval '1 day'
            `)) as unknown as { n: number }[],
        );
        confirmedNotes += rows[0]?.n ?? 0;
      }

      await db1
        .insert(platformDailyStats)
        .values({ day: target, practiceId: practice.id, confirmedNotes })
        .onConflictDoUpdate({
          target: [platformDailyStats.day, platformDailyStats.practiceId],
          set: { confirmedNotes },
        });
      processed++;
    } catch (err) {
      console.error(
        `[platform-rollup] failed for practice ${practice.id}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return { practices: processed };
}

export const platformRollup = inngest.createFunction(
  { id: "platform-rollup", triggers: [{ cron: "0 4 * * *" }] }, // 04:00 UTC
  async ({ step }) => {
    const result = await step.run("rollup", () => runPlatformRollup());
    return { ok: true, ...result };
  },
);
