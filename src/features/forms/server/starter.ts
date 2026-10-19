import "server-only";

import { and, eq, ne, sql } from "drizzle-orm";

import { deriveLockedKeys } from "@/features/forms/fork-rules";
import { canManageKind, type FormKind } from "@/features/forms/guard";
import { parseFormSchema } from "@/features/forms/schema";
import { resolveStarter } from "@/features/platform/server/formTemplates";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  templateLineage,
} from "@/lib/db/tier1/schema";

// Starter install core. Plain module (not "use server") so isolation tests
// can call it with a hand-built context; actions.ts wraps it.
//
// One live fork per starter per practice: consent assignment resolves the
// practice's consent form BY starter key (assign.ts), so a second active copy
// would make "which consent did the patient sign" ambiguous, and the forms
// list would show two identical rows. An archived fork does not count — the
// practice retired it and may start over.

export type StarterInstallResult =
  | { ok: true; templateId: string }
  | {
      ok: false;
      error: {
        code: "GONE" | "FORBIDDEN" | "CONFLICT";
        message: string;
        existingTemplateId?: string;
      };
    };

export async function createFromStarterForContext(
  ctx: PracticeContext,
  input: { starterKey: string },
): Promise<StarterInstallResult> {
  // Platform-managed defaults override the code STARTERS by key (W2);
  // either way the schema is SNAPSHOTTED into the practice below.
  const starter = await resolveStarter(input.starterKey);
  if (!starter) {
    return { ok: false, error: { code: "GONE", message: "Șablonul cerut nu există." } };
  }
  if (!canManageKind(ctx, starter.kind as FormKind)) {
    return {
      ok: false,
      error: {
        code: "FORBIDDEN",
        message: "Rolul dumneavoastră nu poate administra acest tip de formular.",
      },
    };
  }

  // W8: the fork's inherited core. Derived from the starter schema rather than
  // hand-listed, so a new platform template cannot ship with an empty lock list
  // by omission — it is exactly the fields §5.3 protects (safety-typed, and
  // legalCore consent wording).
  const parsedStarter = parseFormSchema(starter.schema);
  const lockedFieldKeys = parsedStarter.success
    ? deriveLockedKeys(parsedStarter.data)
    : [];

  return db1.transaction(async (tx) => {
    // Serialise installs of the same starter in the same practice: there is
    // no row to lock yet, so two concurrent clicks would both pass the check.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`starter:${ctx.practiceId}:${input.starterKey}`}))`,
    );
    const [existing] = await tx
      .select({ id: formTemplates.id })
      .from(formTemplates)
      .where(
        and(
          eq(formTemplates.practiceId, ctx.practiceId),
          eq(formTemplates.sourceStarterKey, input.starterKey),
          ne(formTemplates.status, "archived"),
        ),
      )
      .limit(1);
    if (existing) {
      return {
        ok: false as const,
        error: {
          code: "CONFLICT" as const,
          message: "Cabinetul are deja acest formular — l-am deschis pe cel existent.",
          existingTemplateId: existing.id,
        },
      };
    }

    const [template] = await tx
      .insert(formTemplates)
      .values({
        practiceId: ctx.practiceId,
        kind: starter.kind,
        name: starter.name,
        source: "starter_template",
        sourceStarterKey: input.starterKey,
        sourceVersion: starter.version,
        lockedFieldKeys,
      })
      .returning({ id: formTemplates.id });
    await tx.insert(formTemplateVersions).values({
      templateId: template.id,
      version: 1,
      schema: starter.schema,
    });
    // The lineage row. upstream_version_seen starts AT the forked version: a
    // practice that just forked is up to date by definition and must not be
    // told there is an update waiting.
    await tx.insert(templateLineage).values({
      practiceTemplateId: template.id,
      sourceStarterKey: input.starterKey,
      forkedFromVersion: starter.version,
      upstreamVersionSeen: starter.version,
    });
    return { ok: true as const, templateId: template.id };
  });
}
