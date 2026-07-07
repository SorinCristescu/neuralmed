import { and, eq, inArray, sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions } from "@/lib/db/tier1/schema";

// Review queue (TASK-043, PRD § Dashboard / Review Queue + US-006). The
// physician's draft_ready visits, OLDEST-FIRST — the "magic moment" list a
// doctor works down after clinic. Physician-scoped like the rest of scribe;
// RLS enforces the same at the DB.

export type ReviewQueueItem = {
  visitId: string;
  patientName: string;
  formName: string;
  draftReadyAt: string; // ISO — when the visit became draft_ready
};

export async function getReviewQueueForContext(
  ctx: PracticeContext,
): Promise<{ items: ReviewQueueItem[] }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) =>
      // Order + age by draft_ready_at (stamped once at the transition;
      // coalesce to updated_at only for any pre-0014 rows). id tiebreaks so a
      // shared timestamp still yields a stable order.
      (await tx.execute(sql`
        select v.id, p.full_name, v.note_template_version_id,
               coalesce(v.draft_ready_at, v.updated_at) as ready_at
        from tier2.visits v
        join tier2.patients p on p.id = v.patient_id
        where v.practice_id = ${ctx.practiceId}
          and v.physician_id = ${ctx.memberId}
          and v.status = 'draft_ready'
        order by ready_at asc, v.id asc
      `)) as unknown as {
        id: string;
        full_name: string;
        note_template_version_id: string;
        ready_at: string | Date;
      }[],
  );

  if (rows.length === 0) return { items: [] };

  // Form (note-type) names live in tier1 — one non-PHI, practice-scoped lookup
  // for the labels (defense in depth: a cross-practice version resolves to the
  // default, never another practice's form name).
  const versionIds = [...new Set(rows.map((r) => r.note_template_version_id))];
  const names = await db1
    .select({ versionId: formTemplateVersions.id, name: formTemplates.name })
    .from(formTemplateVersions)
    .innerJoin(
      formTemplates,
      eq(formTemplates.id, formTemplateVersions.templateId),
    )
    .where(
      and(
        inArray(formTemplateVersions.id, versionIds),
        eq(formTemplates.practiceId, ctx.practiceId),
      ),
    );
  const nameByVersion = new Map(names.map((n) => [n.versionId, n.name]));

  return {
    items: rows.map((r) => ({
      visitId: r.id,
      patientName: r.full_name,
      formName: nameByVersion.get(r.note_template_version_id) ?? "Notă clinică",
      draftReadyAt: new Date(r.ready_at).toISOString(),
    })),
  };
}
