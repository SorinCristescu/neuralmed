import { sql } from "drizzle-orm";

import { pushHighPriorityTask } from "@/features/notifications/server/notify";
import { reportOps } from "@/lib/observability/alerts";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedPracticeContext,
  runWithAuditedSystemContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// Stuck-visit sweep (TASK-076, PRD § Edge Cases — Scribe: "Deepgram outage /
// job stuck > 30 min ... flagged by nightly+15-min sweeps; physician
// notified; manual path offered; retry when vendor recovers").
//
// The pipeline already covers its own failures (waitForEvent timeout +
// onFailure). This sweep is the backstop for the cases the pipeline can't
// see: a visit.ended event Inngest accepted but never ran, or a crashed run
// whose onFailure itself failed. It runs every 15 minutes (which subsumes
// the PRD's nightly sweep).
//
// Threshold: 35 minutes — the pipeline's own 30-minute transcript window
// gets the first shot at flagging; the sweep only claims visits the
// pipeline demonstrably abandoned.
//
// RLS shape: visits SELECT is practice-scoped (system context finds the
// candidates cheaply), but visits UPDATE is physician-scoped — so flags are
// written under a reconstructed treating-physician context per physician,
// the generate-visit-summary pattern.

const STUCK_MESSAGE =
  "Procesarea durează neobișnuit de mult — serviciul de transcriere pare " +
  "indisponibil. Înregistrarea audio este păstrată; reîncercați procesarea " +
  "sau documentați vizita manual.";

const STUCK_MINUTES = 35;

type Notify = (input: {
  practiceId: string;
  assigneeRole: "physician";
  physicianId: string;
}) => Promise<void>;

function physicianContext(practiceId: string, physicianId: string): PracticeContext {
  return {
    practiceId,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
}

async function findStuckByPhysician(
  practiceId: string,
): Promise<Map<string, string[]>> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) =>
      (await tx.execute(sql`
        select id, physician_id from tier2.visits
        where practice_id = ${practiceId}
          and status in ('ended', 'processing')
          and processing_error is null
          and coalesce(ended_at, started_at, created_at)
                < now() - make_interval(mins => ${STUCK_MINUTES})
      `)) as unknown as { id: string; physician_id: string }[],
  );
  const byPhysician = new Map<string, string[]>();
  for (const row of rows) {
    const list = byPhysician.get(row.physician_id) ?? [];
    list.push(row.id);
    byPhysician.set(row.physician_id, list);
  }
  return byPhysician;
}

export async function runStuckVisitSweep(
  opts: { practiceIds?: string[]; notify?: Notify } = {},
): Promise<{ flagged: number }> {
  const notify = opts.notify ?? pushHighPriorityTask;
  const rows = await db1.select({ id: practices.id }).from(practices);
  const targets = opts.practiceIds
    ? rows.filter((r) => opts.practiceIds?.includes(r.id))
    : rows;

  let flagged = 0;
  for (const practice of targets) {
    let byPhysician: Map<string, string[]>;
    try {
      byPhysician = await findStuckByPhysician(practice.id);
    } catch (err) {
      console.error(
        `[stuck-sweep] scan failed for practice ${practice.id}:`,
        err instanceof Error ? err.message : err,
      );
      continue;
    }

    for (const [physicianId, visitIds] of byPhysician) {
      const ctx = physicianContext(practice.id, physicianId);
      try {
        // Re-checked predicate in the UPDATE: a pipeline that finished
        // between scan and flag (status moved on / error already set) is
        // left alone.
        const updated = await runWithAuditedPracticeContext(
          ctx,
          { action: "visit.write", resourceTable: "tier2.visits" },
          async (tx) =>
            (await tx.execute(sql`
              update tier2.visits
              set processing_error = ${STUCK_MESSAGE}
              where id in (${sql.join(visitIds.map((id) => sql`${id}`), sql`, `)})
                and status in ('ended', 'processing')
                and processing_error is null
              returning id
            `)) as unknown as { id: string }[],
        );
        flagged += updated.length;
        if (updated.length > 0) {
          // Best-effort nudge — the flag is already durable in tier2.
          await notify({
            practiceId: practice.id,
            assigneeRole: "physician",
            physicianId,
          });
        }
      } catch (err) {
        console.error(
          `[stuck-sweep] flag failed for physician ${physicianId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }
  if (flagged > 0) {
    // Alerting signal (TASK-082): any sweep hit means the pipeline lost
    // work — the PRD's "stuck-visit sweep hits" alert rule keys on this.
    reportOps("stuck_visit_flagged", { flagged });
  }
  return { flagged };
}

export const sweepStuckVisits = inngest.createFunction(
  { id: "sweep-stuck-visits", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) => {
    const result = await step.run("sweep", () => runStuckVisitSweep());
    return { ok: true, ...result };
  },
);
