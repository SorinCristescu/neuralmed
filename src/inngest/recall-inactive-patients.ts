import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { createSystemTask } from "@/features/tasks/server/tasks";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// Inactive-patient recall (TASK-090, FR data-model note + reports §2.1).
// Weekly job: for each treating physician, patients whose LAST visit is
// older than the practice's recall window become open `patient_recall`
// tasks — the human decides whether/how to reach out (no automatic patient
// messaging in v1: business-initiated WhatsApp needs approved templates,
// and recall outreach is a judgment call, not a cron's).
//
// Cadence source: practices.settings.recallMonths (default 6, clamp 1–36) —
// same window the assistant's getRecallList and the recall report use.
// Dedupe: a patient with an OPEN recall task for that physician is skipped,
// so weekly runs never stack duplicates; capped per physician per run so a
// newly-enabled practice gets a digestible list, not a flood.

const DEFAULT_RECALL_MONTHS = 6;
const MAX_TASKS_PER_PHYSICIAN_RUN = 20;

export function recallMonthsFrom(settings: unknown): number {
  const raw = (settings as { recallMonths?: unknown } | null)?.recallMonths;
  const n = typeof raw === "number" ? Math.round(raw) : DEFAULT_RECALL_MONTHS;
  return Math.min(Math.max(n, 1), 36);
}

function physicianContext(practiceId: string, physicianId: string): PracticeContext {
  return {
    practiceId,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
}

async function duePatients(
  ctx: PracticeContext,
  months: number,
): Promise<{ patientId: string; lastVisit: string | Date }[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select p.id as patient_id,
               max(coalesce(v.started_at, v.created_at)) as last_visit
        from tier2.patients p
        join tier2.visits v on v.patient_id = p.id
        where v.physician_id = ${ctx.memberId}
          -- An aborted capture (0077) is not a visit the patient had.
          and v.status <> 'aborted'
          and not exists (
            select 1 from tier2.tasks t
            where t.practice_id = ${ctx.practiceId}
              and t.physician_id = ${ctx.memberId}
              and t.patient_id = p.id
              and t.source = 'patient_recall'
              and t.status = 'open'
          )
        group by p.id
        having max(coalesce(v.started_at, v.created_at))
                 < now() - (${months} || ' months')::interval
        order by last_visit asc
        limit ${MAX_TASKS_PER_PHYSICIAN_RUN}
      `)) as unknown as { patient_id: string; last_visit: string | Date }[],
  );
  return rows.map((r) => ({ patientId: r.patient_id, lastVisit: r.last_visit }));
}

export async function runPatientRecall(
  opts: { practiceIds?: string[] } = {},
): Promise<{ created: number }> {
  const practiceRows = await db1
    .select({ id: practices.id, settings: practices.settings })
    .from(practices);
  const targets = opts.practiceIds
    ? practiceRows.filter((p) => opts.practiceIds?.includes(p.id))
    : practiceRows;

  let created = 0;
  for (const practice of targets) {
    const months = recallMonthsFrom(practice.settings);
    const physicians = await db1
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.practiceId, practice.id), eq(members.role, "physician")));

    for (const physician of physicians) {
      const ctx = physicianContext(practice.id, physician.id);
      try {
        const due = await duePatients(ctx, months);
        for (const patient of due) {
          await createSystemTask({
            practiceId: practice.id,
            assigneeRole: "physician",
            physicianId: physician.id,
            patientId: patient.patientId,
            source: "patient_recall",
            detail: {
              lastVisit: new Date(patient.lastVisit).toISOString(),
              recallMonths: months,
            },
          });
          created++;
        }
      } catch (err) {
        console.error(
          `[recall] failed for physician ${physician.id}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }
  return { created };
}

export const recallInactivePatients = inngest.createFunction(
  // Monday 05:00 UTC — the week's recall list waits in the physician's
  // tasks before the first consultation.
  { id: "recall-inactive-patients", triggers: [{ cron: "0 5 * * 1" }] },
  async ({ step }) => {
    const result = await step.run("recall", () => runPatientRecall());
    return { ok: true, ...result };
  },
);
