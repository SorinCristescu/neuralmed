import "server-only";

import { deriveLockedKeys } from "@/features/forms/fork-rules";
import { STARTERS } from "@/features/forms/starters";
import { json, textArray, type Row } from "@/lib/demo/builders/bulk";

// The demo cabinet's forms, installed from the platform starters the way
// createFromStarterForContext does (src/features/forms/server/starter.ts) —
// same lineage row, same locked keys — but PUBLISHED and active straight
// away: a demo cabinet has nobody to review a draft before the first visit.

export function templateRows(input: {
  practiceId: string;
  starterKeys: readonly string[];
  publishedBy: string;
  publishedAt: string;
  newId: () => string;
}): { templates: Row[]; versions: Row[]; lineage: Row[]; templateId: Record<string, string>; versionId: Record<string, string> } {
  const templates: Row[] = [];
  const versions: Row[] = [];
  const lineage: Row[] = [];
  const templateId: Record<string, string> = {};
  const versionId: Record<string, string> = {};
  for (const key of input.starterKeys) {
    const starter = STARTERS[key];
    if (!starter) throw new Error(`demo: starter ${key} missing`);
    const tid = input.newId();
    const vid = input.newId();
    templateId[key] = tid;
    versionId[key] = vid;
    templates.push({
      id: tid,
      practice_id: input.practiceId,
      kind: starter.kind,
      name: starter.name,
      status: "active",
      current_version: 1,
      source: "starter_template",
      source_starter_key: key,
      source_version: 1,
      locked_field_keys: textArray(deriveLockedKeys(starter.schema)),
    });
    versions.push({
      id: vid,
      template_id: tid,
      version: 1,
      schema: json(starter.schema),
      published_by: input.publishedBy,
      published_at: input.publishedAt,
    });
    lineage.push({
      practice_template_id: tid,
      source_starter_key: key,
      forked_from_version: 1,
      upstream_version_seen: 1,
    });
  }
  return { templates, versions, lineage, templateId, versionId };
}
