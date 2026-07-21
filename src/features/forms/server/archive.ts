import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { canManageKind, type FormKind } from "@/features/forms/guard";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates } from "@/lib/db/tier1/schema";

// Archive core (TASK-077, PRD § Edge Cases — Forms: "Template archived
// while assigned to a visit type → block archive until visit type
// reassigned"). Plain module (not "use server") so isolation tests can call
// it with a hand-built context; actions.ts wraps it.
//
// Archived templates keep every version — historical visits render against
// their snapshotted schema; archiving only stops NEW assignment/use. The
// visit-type check and the status flip run in one transaction with the
// template row locked, so a concurrent assignment cannot slip between
// check and archive.

export type ArchiveResult =
  | { ok: true; alreadyArchived: boolean }
  | { ok: false; error: { code: "GONE" | "FORBIDDEN" | "CONFLICT"; message: string } };

export async function archiveTemplateForContext(
  ctx: PracticeContext,
  input: { templateId: string },
): Promise<ArchiveResult> {
  return db1.transaction(async (tx) => {
    const [template] = await tx
      .select()
      .from(formTemplates)
      .where(
        and(
          eq(formTemplates.id, input.templateId),
          eq(formTemplates.practiceId, ctx.practiceId),
        ),
      )
      .for("update");
    if (!template) {
      return {
        ok: false as const,
        error: {
          code: "GONE" as const,
          message: "Formularul nu există sau nu aparține cabinetului.",
        },
      };
    }
    if (!canManageKind(ctx, template.kind as FormKind)) {
      return {
        ok: false as const,
        error: {
          code: "FORBIDDEN" as const,
          message: "Rolul dumneavoastră nu poate administra acest tip de formular.",
        },
      };
    }
    if (template.status === "archived") {
      return { ok: true as const, alreadyArchived: true };
    }

    const blockers = (await tx.execute(sql`
      select name from tier1.visit_types
      where practice_id = ${ctx.practiceId}
        and (note_template_id = ${template.id}
             or intake_template_id = ${template.id})
    `)) as unknown as { name: string }[];
    if (blockers.length > 0) {
      return {
        ok: false as const,
        error: {
          code: "CONFLICT" as const,
          message: `Formularul este folosit de ${blockers.length === 1 ? "tipul de vizită" : "tipurile de vizită"}: ${blockers
            .map((b) => b.name)
            .join(", ")}. Realocați-le mai întâi un alt formular, apoi arhivați.`,
        },
      };
    }

    await tx
      .update(formTemplates)
      .set({ status: "archived" })
      .where(eq(formTemplates.id, template.id));
    return { ok: true as const, alreadyArchived: false };
  });
}

// The flip side of the archive block: a template being assigned to a visit
// type must exist in the practice, match the slot's kind, and not be
// archived. Shared by upsertVisitType (operational.ts).
export async function validateAssignableTemplate(
  practiceId: string,
  input: { templateId: string; kind: "clinical_note" | "previsit_intake" },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const template = await db1.query.formTemplates.findFirst({
    where: and(
      eq(formTemplates.id, input.templateId),
      eq(formTemplates.practiceId, practiceId),
      eq(formTemplates.kind, input.kind),
    ),
    columns: { status: true },
  });
  if (!template) {
    return { ok: false, message: "Formularul ales nu există sau nu are tipul potrivit." };
  }
  if (template.status === "archived") {
    return {
      ok: false,
      message: "Formularul ales este arhivat — alegeți unul activ sau republicați-l.",
    };
  }
  return { ok: true };
}
