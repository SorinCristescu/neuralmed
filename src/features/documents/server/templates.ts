import "server-only";

import { and, eq, isNull, or, sql } from "drizzle-orm";

import {
  DOCUMENT_CATALOGUE,
  type DocumentKind,
} from "@/features/documents/catalogue";
import type { IssuableTemplate } from "@/features/documents/server/issue";
import { db1 } from "@/lib/db/tier1/client";
import { documentTemplate } from "@/lib/db/tier1/schema";

// Document template storage (W7, tier1.document_template from 0067).
//
// Two levels, the same shape platform_form_templates has for forms: a row with
// practice_id NULL is the platform default, and a practice row of the same
// kind overrides it. A practice never edits the platform row.

/**
 * Seed the platform's free-form document templates from the code catalogue.
 *
 * ⚠️ THE STATUTORY FIVE ARE SKIPPED, and skipping them is the point. Their
 * catalogue entries carry `body: null` because the prescribed layouts are
 * unpublished (state-platform-alignment.md §3.5), and `body` is NOT NULL in
 * 0067 — so the schema itself refuses to store a statutory template that does
 * not exist. There is no path here that could seed a placeholder body for one.
 *
 * Idempotent: onConflictDoNothing on (practice, kind, name), so re-running
 * never overwrites an operator's edits.
 */
export async function seedPlatformDocumentTemplates(): Promise<{
  seeded: number;
  skipped: { kind: string; reason: string }[];
}> {
  let seeded = 0;
  const skipped: { kind: string; reason: string }[] = [];

  for (const entry of DOCUMENT_CATALOGUE) {
    if (entry.body === null) {
      skipped.push({
        kind: entry.kind,
        reason: entry.deferredReason ?? "Fără machetă publicată.",
      });
      continue;
    }
    const inserted = await db1
      .insert(documentTemplate)
      .values({
        practiceId: null,
        kind: entry.kind,
        name: entry.name,
        isOfficialForm: entry.isOfficialForm,
        status: "active",
        body: entry.body,
        requiredFields: entry.requiredFields,
      })
      .onConflictDoNothing()
      .returning({ id: documentTemplate.id });
    seeded += inserted.length;
  }
  return { seeded, skipped };
}

/**
 * The template a practice should use for a document kind: their own if they
 * have an active one, otherwise the platform's.
 *
 * Returns null when neither exists — which is the state of all five statutory
 * kinds, and is what makes "the platform cannot issue a CNAS form yet" a fact
 * about the data rather than a rule someone has to remember.
 */
export async function resolveDocumentTemplate(
  practiceId: string,
  kind: DocumentKind,
): Promise<IssuableTemplate | null> {
  const rows = await db1
    .select({
      id: documentTemplate.id,
      kind: documentTemplate.kind,
      body: documentTemplate.body,
      requiredFields: documentTemplate.requiredFields,
      isOfficialForm: documentTemplate.isOfficialForm,
      practiceId: documentTemplate.practiceId,
    })
    .from(documentTemplate)
    .where(
      and(
        eq(documentTemplate.kind, kind),
        eq(documentTemplate.status, "active"),
        or(
          eq(documentTemplate.practiceId, practiceId),
          isNull(documentTemplate.practiceId),
        ),
      ),
    )
    // The practice's own row first — NULLS LAST puts the platform fallback
    // behind it, so `[0]` is the override whenever one exists.
    .orderBy(sql`${documentTemplate.practiceId} NULLS LAST`)
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    body: row.body,
    requiredFields: row.requiredFields ?? [],
    isOfficialForm: row.isOfficialForm,
    practiceId: row.practiceId,
  };
}
