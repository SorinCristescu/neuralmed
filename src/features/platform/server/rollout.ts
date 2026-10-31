import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { pickRolloutTarget } from "@/features/forms/fork-lifecycle";
import { deriveLockedKeys } from "@/features/forms/fork-rules";
import { parseFormSchema } from "@/features/forms/schema";
import { resolveStarter } from "@/features/platform/server/formTemplates";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  platformFormTemplates,
  practices,
  templateLineage,
} from "@/lib/db/tier1/schema";

// Platformă → Șabloane → «Activ în toate cabinetele» (0100; plan Pas 3b).
//
// A template marked applies_to_all is PUBLISHED in every cabinet, so the
// assignment engine finds it without anyone in the cabinet adopting it
// (resolvePracticeTemplate wants an active fork with a published version):
//
//   * no copy in the cabinet          → a published copy, managed_by_platform;
//   * a copy the platform still manages, behind the platform version
//                                     → the new version, published;
//   * a copy the cabinet changed (published its own version, or is editing a
//     draft)                          → left alone; the builder already offers
//     the platform update (UpstreamUpdates), the cabinet decides;
//   * only archived copies            → left alone: the cabinet's archive
//     wins (7.6). «Restaurează» in Formulare brings it back.
//
// Idempotent and safe to re-run: the same advisory lock as a manual install
// (starter.ts) serialises it per cabinet and key.

export type RolloutReport = { created: number; updated: number; kept: number };

export async function rolloutTemplate(
  key: string,
  opts: { practiceIds?: string[] } = {},
): Promise<RolloutReport> {
  const report: RolloutReport = { created: 0, updated: 0, kept: 0 };
  const starter = await resolveStarter(key);
  if (!starter) return report;
  const parsed = parseFormSchema(starter.schema);
  if (!parsed.success) {
    console.error(`[rollout] ${key}: the platform schema does not parse; nothing rolled out`);
    return report;
  }
  const lockedFieldKeys = deriveLockedKeys(parsed.data);

  const targets = await db1
    .select({ id: practices.id })
    .from(practices)
    .where(opts.practiceIds?.length ? inArray(practices.id, opts.practiceIds) : sql`true`);

  for (const { id: practiceId } of targets) {
    const outcome = await db1.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`starter:${practiceId}:${key}`}))`);
      // Every copy, archived ones included: an archived copy means the
      // cabinet retired the form, and the rollout must not bring it back.
      const forks = await tx
        .select({
          id: formTemplates.id,
          status: formTemplates.status,
          currentVersion: formTemplates.currentVersion,
          sourceVersion: formTemplates.sourceVersion,
          managed: formTemplates.managedByPlatform,
        })
        .from(formTemplates)
        .where(and(eq(formTemplates.practiceId, practiceId), eq(formTemplates.sourceStarterKey, key)));
      const target = pickRolloutTarget(forks);
      if (target.kind === "retired") return "kept" as const;

      if (target.kind === "create") {
        const [template] = await tx
          .insert(formTemplates)
          .values({
            practiceId,
            kind: starter.kind,
            name: starter.name,
            status: "active",
            currentVersion: 1,
            source: "starter_template",
            sourceStarterKey: key,
            sourceVersion: starter.version,
            lockedFieldKeys,
            managedByPlatform: true,
          })
          .returning({ id: formTemplates.id });
        await tx.insert(formTemplateVersions).values({
          templateId: template.id,
          version: 1,
          schema: parsed.data,
          publishedAt: new Date(),
        });
        await tx.insert(templateLineage).values({
          practiceTemplateId: template.id,
          sourceStarterKey: key,
          forkedFromVersion: starter.version,
          upstreamVersionSeen: starter.version,
        });
        return "created" as const;
      }

      const fork = target.fork;
      if (!fork.managed || (fork.sourceVersion ?? 0) >= starter.version) return "kept" as const;

      // A draft row past the published version means the cabinet is editing:
      // its work wins, the update waits in the builder.
      const [draft] = await tx
        .select({ id: formTemplateVersions.id })
        .from(formTemplateVersions)
        .where(
          and(
            eq(formTemplateVersions.templateId, fork.id),
            eq(formTemplateVersions.version, fork.currentVersion + 1),
          ),
        )
        .limit(1);
      if (draft) return "kept" as const;

      const next = fork.currentVersion + 1;
      await tx.insert(formTemplateVersions).values({
        templateId: fork.id,
        version: next,
        schema: parsed.data,
        publishedAt: new Date(),
      });
      await tx
        .update(formTemplates)
        .set({ currentVersion: next, sourceVersion: starter.version, status: "active", name: starter.name, lockedFieldKeys })
        .where(eq(formTemplates.id, fork.id));
      await tx
        .update(templateLineage)
        .set({ upstreamVersionSeen: starter.version, updatedAt: new Date() })
        .where(eq(templateLineage.practiceTemplateId, fork.id));
      return "updated" as const;
    });
    report[outcome] += 1;
  }
  return report;
}

/** Every template marked «toate cabinetele», into one cabinet (a new one). */
export async function rolloutAllInto(practiceId: string): Promise<void> {
  const rows = await db1
    .select({ key: platformFormTemplates.key })
    .from(platformFormTemplates)
    .where(and(eq(platformFormTemplates.appliesToAll, true), eq(platformFormTemplates.active, true)));
  for (const { key } of rows) {
    try {
      await rolloutTemplate(key, { practiceIds: [practiceId] });
    } catch (err) {
      console.error(`[rollout] ${key} into ${practiceId} failed:`, err instanceof Error ? err.message : err);
    }
  }
}

/** Turn «toate cabinetele» on or off; turning it on rolls it out now. */
export async function setAppliesToAll(input: { id: string; appliesToAll: boolean }): Promise<RolloutReport | null> {
  const [row] = await db1
    .update(platformFormTemplates)
    .set({ appliesToAll: input.appliesToAll })
    .where(eq(platformFormTemplates.id, input.id))
    .returning({ key: platformFormTemplates.key, active: platformFormTemplates.active });
  if (!row || !input.appliesToAll || !row.active) return null;
  return rolloutTemplate(row.key);
}

/** After a platform save or publish: a template every cabinet gets follows at once. */
export async function rolloutIfAppliesToAll(where: { id?: string; key?: string }): Promise<RolloutReport | null> {
  const [row] = await db1
    .select({ key: platformFormTemplates.key, appliesToAll: platformFormTemplates.appliesToAll, active: platformFormTemplates.active })
    .from(platformFormTemplates)
    .where(where.id ? eq(platformFormTemplates.id, where.id) : eq(platformFormTemplates.key, where.key ?? ""))
    .limit(1);
  if (!row?.appliesToAll || !row.active) return null;
  return rolloutTemplate(row.key);
}
