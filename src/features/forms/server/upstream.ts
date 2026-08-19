import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";

import {
  describeDivergence,
  isSafetyTypeCorrection,
} from "@/features/forms/fork-rules";
import { parseFormSchema } from "@/features/forms/schema";
import { resolveStarter } from "@/features/platform/server/formTemplates";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  templateLineage,
  templateMergeLog,
} from "@/lib/db/tier1/schema";

// Upstream updates and the two automatic merges (W8, spec §5.5 :786-794).
//
//   "When a platform artefact gains a new version, every practice forked from
//    it is notified. The practice sees what changed and chooses to merge or
//    stay. Two exceptions merge automatically, without asking:
//      · a legally mandated consent-text update;
//      · a safety-type correction on a core field.
//    Everything else is the practice's choice. Never silently rewrite a
//    practice's active template."
//
// ── R4: THE PROPERTY THIS MODULE IS NOT ALLOWED TO BREAK ───────────────────
// implementation-plan.md §6 R4 names the risk exactly: the shipped
// snapshot-on-copy model makes it IMPOSSIBLE for a platform edit to disturb a
// practice's active form, and W8 is the package that could remove that.
//
// It is preserved here by construction, not by care:
//
//   · listUpstreamUpdates() is READ-ONLY. Notifying is the default path and it
//     cannot write anything.
//   · applyMandatedMerge() is the ONLY function in this codebase that rewrites
//     a practice's template without being asked, and it refuses unless the
//     upstream version independently qualifies under one of §5.5's two
//     categories. A caller cannot pass a flag to make it merge.
//   · Every automatic merge writes a tier1.template_merge_log row carrying the
//     PREVIOUS schema. An unasked change that leaves no trace and an unasked
//     change that never happened are otherwise the same observable state.
//
// ── WHY THE TWO CATEGORIES ARE DETECTED DIFFERENTLY ────────────────────────
// A mandated consent update is a claim about the LAW. No diff of two schemas
// can distinguish it from an editorial rewording, so it is an explicit
// operator flag on the platform version (platform_form_templates.
// mandated_change) and this module trusts nothing else.
//
// A safety-type correction is a claim about the SCHEMA, and is therefore
// computed — isSafetyTypeCorrection compares the two versions directly. It
// returns true only when a field GAINS or CHANGES a safety type; a version
// that REMOVES one is a weakening, not a correction, and goes through the
// ordinary ask-first path like everything else.

export type UpstreamUpdate = {
  practiceTemplateId: string;
  templateName: string;
  sourceStarterKey: string;
  forkedFromVersion: number;
  upstreamVersionSeen: number | null;
  latestVersion: number;
  changeNote: string | null;
  /** Which §5.5 exception applies, if any. `null` = the practice chooses. */
  autoMergeReason: "mandated_consent" | "safety_type_correction" | null;
  /** What this practice added on top of the fork, for the merge display. */
  divergence: { added: string[]; removed: string[]; relabelled: string[] } | null;
};

/**
 * Every fork in this practice whose origin has moved on.
 *
 * READ-ONLY. Nothing here writes, which is what makes "notify" the safe
 * default and "merge" the deliberate act.
 */
export async function listUpstreamUpdates(
  practiceId: string,
): Promise<UpstreamUpdate[]> {
  const forks = await db1
    .select({
      templateId: formTemplates.id,
      templateName: formTemplates.name,
      currentVersion: formTemplates.currentVersion,
      sourceStarterKey: templateLineage.sourceStarterKey,
      forkedFromVersion: templateLineage.forkedFromVersion,
      upstreamVersionSeen: templateLineage.upstreamVersionSeen,
    })
    .from(templateLineage)
    .innerJoin(formTemplates, eq(formTemplates.id, templateLineage.practiceTemplateId))
    .where(
      and(
        eq(formTemplates.practiceId, practiceId),
        // An archived template is not waiting for anything.
        sql`${formTemplates.status} <> 'archived'`,
      ),
    );

  const updates: UpstreamUpdate[] = [];
  for (const fork of forks) {
    const origin = await resolveStarter(fork.sourceStarterKey);
    // An origin that no longer resolves — the operator deactivated the
    // platform row, which the 0041 kill-switch makes deliberate — is not an
    // update. The practice keeps its snapshot, which is the whole point of
    // snapshot-on-copy.
    if (!origin) continue;

    const seen = fork.upstreamVersionSeen ?? fork.forkedFromVersion;
    if (origin.version <= seen) continue;

    const platformRow = await platformMeta(fork.sourceStarterKey);
    const autoMergeReason = await classifyUpdate({
      starterKey: fork.sourceStarterKey,
      practiceTemplateId: fork.templateId,
      currentVersion: fork.currentVersion,
      mandated: platformRow?.mandatedChange ?? false,
      originSchema: origin.schema,
    });

    updates.push({
      practiceTemplateId: fork.templateId,
      templateName: fork.templateName,
      sourceStarterKey: fork.sourceStarterKey,
      forkedFromVersion: fork.forkedFromVersion,
      upstreamVersionSeen: fork.upstreamVersionSeen,
      latestVersion: origin.version,
      changeNote: platformRow?.changeNote ?? null,
      autoMergeReason,
      divergence: await computeDivergence(
        fork.templateId,
        fork.currentVersion,
        origin.schema,
      ),
    });
  }
  return updates;
}

async function platformMeta(key: string) {
  const rows = await db1.execute(sql`
    select mandated_change, change_note
    from tier1.platform_form_templates
    where key = ${key} and active = true
    limit 1
  `);
  const row = (rows as unknown as {
    mandated_change: boolean;
    change_note: string | null;
  }[])[0];
  return row
    ? { mandatedChange: row.mandated_change, changeNote: row.change_note }
    : null;
}

/** Which of §5.5's two exceptions applies, if either. */
async function classifyUpdate(input: {
  starterKey: string;
  practiceTemplateId: string;
  currentVersion: number;
  mandated: boolean;
  originSchema: unknown;
}): Promise<UpstreamUpdate["autoMergeReason"]> {
  // The operator's explicit claim about the law wins and is checked first —
  // it is the category no computation can establish.
  if (input.mandated) return "mandated_consent";

  const current = await publishedSchema(
    input.practiceTemplateId,
    input.currentVersion,
  );
  const origin = parseFormSchema(input.originSchema);
  if (!current || !origin.success) return null;

  return isSafetyTypeCorrection(current, origin.data)
    ? "safety_type_correction"
    : null;
}

async function publishedSchema(templateId: string, version: number) {
  if (version < 1) return null;
  const [row] = await db1
    .select({ schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .where(
      and(
        eq(formTemplateVersions.templateId, templateId),
        eq(formTemplateVersions.version, version),
      ),
    )
    .limit(1);
  if (!row) return null;
  const parsed = parseFormSchema(row.schema);
  return parsed.success ? parsed.data : null;
}

async function computeDivergence(
  templateId: string,
  currentVersion: number,
  originSchema: unknown,
) {
  const current = await publishedSchema(templateId, currentVersion);
  const origin = parseFormSchema(originSchema);
  if (!current || !origin.success) return null;
  return describeDivergence(origin.data, current);
}

/**
 * Acknowledge an upstream version without merging — "we looked, we're staying".
 *
 * §5.5: "Everything else is the practice's choice." A practice that read the
 * change and chose its own version has ANSWERED, and must not be asked again
 * until the next upstream version.
 */
export async function acknowledgeUpstream(input: {
  /**
   * 🔴 ADDED AFTER THE FACT, AND THAT IS THE POINT OF THIS COMMENT. The
   * original signature took only `practiceTemplateId` and `version` — no
   * tenancy at all. tier1 has RLS but is NOT force-scoped, and the worker role
   * sees every row (0015:9), so any caller could acknowledge ANY practice's
   * template and silently stop them being told their consent form had moved
   * upstream.
   *
   * Nothing exploited it because nothing called the function — it had no
   * caller until the UI. The wrapper could have papered over it by passing the
   * session's practiceId; scoping the UPDATE itself is what makes a future
   * caller safe by default.
   */
  practiceId: string;
  practiceTemplateId: string;
  version: number;
}): Promise<{ ok: boolean }> {
  const updated = await db1
    .update(templateLineage)
    .set({ upstreamVersionSeen: input.version })
    .where(
      and(
        eq(templateLineage.practiceTemplateId, input.practiceTemplateId),
        // The lineage row carries no practice_id of its own, so the tenancy
        // check rides on the template it points at.
        sql`exists (
          select 1 from tier1.form_templates ft
          where ft.id = ${templateLineage.practiceTemplateId}
            and ft.practice_id = ${input.practiceId}
        )`,
      ),
    )
    .returning({ id: templateLineage.practiceTemplateId });
  return { ok: updated.length > 0 };
}

export type MergeResult =
  | { ok: true; version: number; reason: string }
  | { ok: false; message: string };

/**
 * Apply one of §5.5's two automatic merges.
 *
 * ⚠️ THE ONLY FUNCTION THAT REWRITES A PRACTICE'S ACTIVE TEMPLATE UNASKED.
 * Every safeguard is therefore inside it rather than at its call sites:
 *
 *   · it re-derives the category itself and REFUSES if neither applies —
 *     there is no parameter a caller can pass to force a merge;
 *   · it writes a new VERSION rather than editing the published one, because
 *     published versions are immutable (FR-004) and a filled note must keep
 *     rendering against the schema it was filled under;
 *   · it logs the previous schema, so the practice can see what changed.
 *
 * ⚠️ IT PRESERVES THE FORK'S ADDITIONS. §5.3 lets a practice add fields; a
 * merge that replaced the schema wholesale would silently delete them, turning
 * a safety correction into data loss. The merged schema is the upstream one
 * PLUS every field the fork added that upstream does not know about.
 */
export async function applyMandatedMerge(input: {
  practiceId: string;
  practiceTemplateId: string;
}): Promise<MergeResult> {
  const [fork] = await db1
    .select({
      templateId: formTemplates.id,
      practiceId: formTemplates.practiceId,
      currentVersion: formTemplates.currentVersion,
      sourceStarterKey: templateLineage.sourceStarterKey,
    })
    .from(templateLineage)
    .innerJoin(formTemplates, eq(formTemplates.id, templateLineage.practiceTemplateId))
    .where(
      and(
        eq(templateLineage.practiceTemplateId, input.practiceTemplateId),
        eq(formTemplates.practiceId, input.practiceId),
      ),
    )
    .limit(1);
  if (!fork) return { ok: false, message: "Formularul nu există." };

  const origin = await resolveStarter(fork.sourceStarterKey);
  if (!origin) return { ok: false, message: "Sursa din bibliotecă nu mai există." };

  const meta = await platformMeta(fork.sourceStarterKey);
  const reason = await classifyUpdate({
    starterKey: fork.sourceStarterKey,
    practiceTemplateId: fork.templateId,
    currentVersion: fork.currentVersion,
    mandated: meta?.mandatedChange ?? false,
    originSchema: origin.schema,
  });
  // The refusal that makes this safe: no caller can assert the category.
  if (!reason) {
    return {
      ok: false,
      message:
        "Această actualizare nu se aplică automat — cabinetul alege dacă o preia.",
    };
  }

  const current = await publishedSchema(fork.templateId, fork.currentVersion);
  const originParsed = parseFormSchema(origin.schema);
  if (!current || !originParsed.success) {
    return { ok: false, message: "Schema nu a putut fi citită." };
  }

  // Upstream, plus what the fork added. See the header — a wholesale replace
  // would turn a safety correction into data loss.
  const upstreamKeys = new Set(originParsed.data.fields.map((f) => f.key));
  const merged = {
    ...originParsed.data,
    fields: [
      ...originParsed.data.fields,
      ...current.fields.filter((f) => !upstreamKeys.has(f.key)),
    ],
  };

  const nextVersion = fork.currentVersion + 1;
  await db1.transaction(async (tx) => {
    await tx.insert(formTemplateVersions).values({
      templateId: fork.templateId,
      version: nextVersion,
      schema: merged,
      publishedAt: new Date(),
    });
    await tx
      .update(formTemplates)
      .set({ currentVersion: nextVersion, status: "active" })
      .where(eq(formTemplates.id, fork.templateId));
    await tx
      .update(templateLineage)
      .set({ upstreamVersionSeen: origin.version })
      .where(eq(templateLineage.practiceTemplateId, fork.templateId));
    await tx.insert(templateMergeLog).values({
      practiceTemplateId: fork.templateId,
      practiceId: input.practiceId,
      sourceStarterKey: fork.sourceStarterKey,
      fromVersion: fork.currentVersion,
      toVersion: nextVersion,
      reason,
      previousSchema: current,
      changeNote: meta?.changeNote ?? null,
    });
  });

  return { ok: true, version: nextVersion, reason };
}

/** What was merged into this practice's templates without asking. */
export async function listMergeLog(practiceId: string) {
  return db1
    .select()
    .from(templateMergeLog)
    .where(eq(templateMergeLog.practiceId, practiceId))
    .orderBy(desc(templateMergeLog.mergedAt))
    .limit(50);
}
