import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions } from "@/lib/db/tier1/schema";

// Follow-up scheduling core (TASK-060, FR-022). Plain module (not
// "use server") so the send cron / webhook path can import it without the
// module-load hazard; actions.ts is the thin request-path wrapper.
//
// The follow-up is 🔵 human-triggered (the physician schedules it from the
// confirmation screen) but automated in execution (the cron sends it, the
// classifier routes the reply). Created only for a CONFIRMED visit the
// physician owns.

export type FollowupTemplate = { id: string; name: string };

export type ScheduleFollowupResult =
  | { ok: true; followupId: string; scheduledAt: string }
  | { ok: false; reason: "no_template" | "visit_not_confirmed" };

const MIN_DAYS = 1;
const MAX_DAYS = 90;

// Published followup-kind templates for the practice (tier1, non-PHI). The
// dialog lists these; an empty list means the practice built none yet.
export async function listFollowupTemplates(
  practiceId: string,
): Promise<FollowupTemplate[]> {
  const rows = await db1
    .select({ id: formTemplates.id, name: formTemplates.name })
    .from(formTemplates)
    .where(
      and(
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.kind, "followup"),
        eq(formTemplates.status, "active"),
      ),
    );
  return rows;
}

// Resolve a followup template to its CURRENT PUBLISHED version (practice-
// scoped — a foreign template id resolves to nothing).
async function resolveFollowupVersion(
  practiceId: string,
  templateId: string,
): Promise<string | null> {
  const [row] = await db1
    .select({ versionId: formTemplateVersions.id })
    .from(formTemplates)
    .innerJoin(
      formTemplateVersions,
      and(
        eq(formTemplateVersions.templateId, formTemplates.id),
        eq(formTemplateVersions.version, formTemplates.currentVersion),
      ),
    )
    .where(
      and(
        eq(formTemplates.id, templateId),
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.kind, "followup"),
      ),
    )
    .limit(1);
  return row?.versionId ?? null;
}

export async function scheduleFollowupForContext(
  ctx: PracticeContext,
  params: { visitId: string; templateId: string; days: number },
): Promise<ScheduleFollowupResult> {
  const days = Math.min(Math.max(Math.round(params.days), MIN_DAYS), MAX_DAYS);
  const versionId = await resolveFollowupVersion(
    ctx.practiceId,
    params.templateId,
  );
  if (!versionId) return { ok: false, reason: "no_template" };

  const outcome = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "followup.write",
      resourceTable: "tier2.followups",
      resourceId: params.visitId,
    },
    async (tx) => {
      // The visit must be the physician's own CONFIRMED visit — RLS already
      // scopes to their rows; the status gate makes "schedule from the
      // confirmation screen" literal, and hands us patient_id for the row.
      const vrows = (await tx.execute(sql`
        select patient_id from tier2.visits
        where id = ${params.visitId}
          and physician_id = ${ctx.memberId}
          and status = 'confirmed'
        limit 1
      `)) as unknown as { patient_id: string }[];
      if (vrows.length === 0) return null;

      const rows = (await tx.execute(sql`
        insert into tier2.followups
          (visit_id, patient_id, physician_id, practice_id,
           template_version_id, scheduled_at)
        values (${params.visitId}, ${vrows[0].patient_id}, ${ctx.memberId},
                ${ctx.practiceId}, ${versionId},
                now() + (${days} || ' days')::interval)
        returning id, scheduled_at
      `)) as unknown as { id: string; scheduled_at: string | Date }[];
      return rows[0];
    },
  );
  if (!outcome) return { ok: false, reason: "visit_not_confirmed" };
  return {
    ok: true,
    followupId: outcome.id,
    scheduledAt: new Date(outcome.scheduled_at).toISOString(),
  };
}
