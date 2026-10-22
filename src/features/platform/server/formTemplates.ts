import "server-only";

import { eq, sql } from "drizzle-orm";

import { STARTERS } from "@/features/forms/starters";
import {
  draftShapeSchema,
  validateForPublish,
  type FormSchemaIssue,
} from "@/features/forms/schema";
import type { FormKind } from "@/features/forms/guard";
import { db1 } from "@/lib/db/tier1/client";
import { platformFormTemplates } from "@/lib/db/tier1/schema";

// Platform-default form templates (W2 — platform M2 remainder). Operator
// content, tier1 only: superAdmin curates the starter library every
// practice copies from at onboarding/creation. A platform row with the same
// `key` as a code STARTER overrides it; the code constant remains the
// zero-config floor. Practices SNAPSHOT schemas on copy — editing a
// platform template never touches existing practice forms.

export type PlatformTemplateRow = {
  id: string;
  key: string;
  kind: FormKind;
  name: string;
  schema: unknown;
  /** tier1.specialty.code, or null for forms that belong to no specialty. */
  specialty: string | null;
  active: boolean;
  /** 0100: every cabinet gets a published copy. */
  appliesToAll: boolean;
  updatedAt: string;
};

export async function listPlatformTemplates(): Promise<PlatformTemplateRow[]> {
  const rows = await db1.query.platformFormTemplates.findMany({
    orderBy: (t, { asc }) => [asc(t.kind), asc(t.name)],
  });
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    kind: r.kind as FormKind,
    name: r.name,
    schema: r.schema,
    specialty: r.specialty,
    active: r.active,
    appliesToAll: r.appliesToAll,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

const KEY_RE = /^[a-z][a-z0-9_]{1,63}$/;

export type SaveResult =
  | { ok: true; id: string }
  | { ok: false; message: string; issues?: FormSchemaIssue[] };

export async function savePlatformTemplate(input: {
  key: string;
  kind: FormKind;
  name: string;
  schema: unknown;
  /** tier1.specialty.code (W6, 0066). null/undefined = belongs to no specialty. */
  specialty?: string | null;
  /**
   * 🔴 W8 / §5.5: mark this version as a LEGALLY MANDATED change, which
   * auto-merges into every practice fork WITHOUT asking. The only thing in the
   * product that rewrites a practice's active template unasked, so it is an
   * explicit operator claim — never inferred from a diff, which cannot tell a
   * mandated wording change from an editorial one.
   */
  mandatedChange?: boolean;
  /** What changed, for the practice to read before choosing to merge. */
  changeNote?: string | null;
}): Promise<SaveResult> {
  if (!KEY_RE.test(input.key)) {
    return { ok: false, message: "Cheia: litere mici, cifre, underscore (2–64)." };
  }
  // The same publish gate practice forms pass — a broken default would
  // propagate to every new practice.
  const validation = validateForPublish(input.schema);
  if (!validation.ok) {
    return {
      ok: false,
      message: "Schema nu trece validarea de publicare.",
      issues: validation.issues,
    };
  }

  const [row] = await db1
    .insert(platformFormTemplates)
    .values({
      key: input.key,
      kind: input.kind,
      name: input.name,
      schema: validation.schema,
      specialty: input.specialty ?? null,
      mandatedChange: input.mandatedChange ?? false,
      changeNote: input.changeNote ?? null,
    })
    .onConflictDoUpdate({
      target: platformFormTemplates.key,
      set: {
        kind: input.kind,
        name: input.name,
        schema: validation.schema,
        specialty: input.specialty ?? null,
        // Every save is a new version. Practices forked from this key become
        // "behind" by one, which is what surfaces the update to them.
        version: sql`${platformFormTemplates.version} + 1`,
        // ⚠️ Reset per save, never sticky. A version marked mandated must not
        // leave the flag set so the NEXT editorial tweak inherits the
        // authority to rewrite every practice's form unasked.
        mandatedChange: input.mandatedChange ?? false,
        changeNote: input.changeNote ?? null,
      },
    })
    .returning({ id: platformFormTemplates.id });
  return { ok: true, id: row.id };
}

export async function setPlatformTemplateActive(input: {
  id: string;
  active: boolean;
}): Promise<void> {
  await db1
    .update(platformFormTemplates)
    .set({ active: input.active })
    .where(eq(platformFormTemplates.id, input.id));
}

// One-click import of the code STARTERS into editable rows (skips keys that
// already exist — never overwrites operator edits).
export async function seedFromStarters(): Promise<{ imported: number }> {
  let imported = 0;
  for (const [key, starter] of Object.entries(STARTERS)) {
    const inserted = await db1
      .insert(platformFormTemplates)
      .values({
        key,
        kind: starter.kind,
        name: starter.name,
        schema: starter.schema,
        // Carry the registry's specialty across. Without this, the one-click
        // import would silently strip every specialty note out of its own
        // group the moment an operator made the rows editable.
        specialty: starter.specialty ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: platformFormTemplates.id });
    imported += inserted.length;
  }
  return { imported };
}

// ---------------------------------------------------------------------------
// Practice-side consumption: the merged starter catalogue. Platform rows
// (active) override code STARTERS by key; both sides feed
// createFromStarter, which snapshots the schema into the practice.
// ---------------------------------------------------------------------------

export type StarterOption = {
  key: string;
  kind: FormKind;
  name: string;
  /** tier1.specialty.code, or null for forms belonging to no specialty. */
  specialty: string | null;
};

/**
 * The merged starter catalogue: platform defaults over code fallbacks.
 *
 * `forSpecialty` ORDERS the result — the physician's own specialty first —
 * and never filters it (W6, 0066). §6 of the spec is explicit that a
 * specialty drives which templates are OFFERED, never which are allowed; a
 * filter here would become a permission check nobody wrote down, and would
 * lock a physician out of a template their competence entitles them to use.
 */
export async function listStarterCatalogue(
  forSpecialty?: string | null,
): Promise<StarterOption[]> {
  const rows = await db1.query.platformFormTemplates.findMany({
    columns: { key: true, kind: true, name: true, specialty: true, active: true },
  });
  const byKey = new Map<string, StarterOption>();
  for (const [key, starter] of Object.entries(STARTERS)) {
    byKey.set(key, {
      key,
      kind: starter.kind,
      name: starter.name,
      specialty: starter.specialty ?? null,
    });
  }
  for (const row of rows) {
    if (row.active) {
      byKey.set(row.key, {
        key: row.key,
        kind: row.kind as FormKind,
        name: row.name,
        // A platform row that names no specialty inherits the one its code
        // fallback declared — overriding a template's schema should not
        // silently strip it out of its own specialty's group.
        specialty: row.specialty ?? STARTERS[row.key]?.specialty ?? null,
      });
    } else {
      // Kill-switch: an inactive platform row hides the key entirely,
      // INCLUDING its code fallback — list and resolveStarter agree.
      byKey.delete(row.key);
    }
  }
  const mine = (o: StarterOption) =>
    forSpecialty && o.specialty === forSpecialty ? 0 : 1;
  return [...byKey.values()].sort(
    (a, b) =>
      mine(a) - mine(b) ||
      a.kind.localeCompare(b.kind) ||
      a.name.localeCompare(b.name),
  );
}

export type ResolvedStarter = {
  kind: FormKind;
  name: string;
  schema: unknown;
  /**
   * The version the caller is copying (W8). A code constant is version 1 by
   * definition — it has no history — and a platform row carries its own. A
   * fork stores this so "is my fork stale" is an integer comparison.
   */
  version: number;
};

export async function resolveStarter(
  key: string,
): Promise<ResolvedStarter | null> {
  const row = await db1.query.platformFormTemplates.findFirst({
    where: eq(platformFormTemplates.key, key),
  });
  if (row && row.active) {
    return {
      kind: row.kind as FormKind,
      name: row.name,
      schema: row.schema,
      version: row.version,
    };
  }
  if (!row && Object.hasOwn(STARTERS, key)) {
    const starter = STARTERS[key];
    // A code constant has no version history — it is whatever ships. Recording
    // it as 1 means a fork from code and a fork from a never-edited platform
    // row compare identically, which is what makes the key the identity.
    return {
      kind: starter.kind,
      name: starter.name,
      schema: starter.schema,
      version: 1,
    };
  }
  // An INACTIVE platform row deliberately shadows its code fallback.
  return null;
}

// ── Visual-builder editing (0081) ──────────────────────────────────────────
// The builder autosaves into draft_schema; only publishPlatformDraft touches
// `schema`, and that is what bumps `version` and tells every practice fork an
// update is waiting. Same split the practice side has between saveDraft and
// publish — an autosave must never notify forty practices.

export type PlatformTemplateDetail = PlatformTemplateRow & {
  version: number;
  /** What the builder opens: the unpublished draft if any, else the live schema. */
  workingSchema: unknown;
  hasDraft: boolean;
};

export async function getPlatformTemplate(
  id: string,
): Promise<PlatformTemplateDetail | null> {
  const row = await db1.query.platformFormTemplates.findFirst({
    where: eq(platformFormTemplates.id, id),
  });
  if (!row) return null;
  return {
    id: row.id,
    key: row.key,
    kind: row.kind as FormKind,
    name: row.name,
    schema: row.schema,
    specialty: row.specialty,
    active: row.active,
    appliesToAll: row.appliesToAll,
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
    workingSchema: row.draftSchema ?? row.schema,
    hasDraft: row.draftSchema !== null,
  };
}

/**
 * A new, INACTIVE template: practices are offered only active rows, so a
 * half-built template never reaches the starter catalogue. The placeholder
 * schema is valid (one section) because `schema` is NOT NULL.
 */
export async function createPlatformTemplate(input: {
  key: string;
  kind: FormKind;
  name: string;
  documentKind?: string;
}): Promise<SaveResult> {
  if (!KEY_RE.test(input.key)) {
    return { ok: false, message: "Cheia: litere mici, cifre, underscore (2–64)." };
  }
  const placeholder = {
    title: input.name,
    locale: "ro",
    ...(input.documentKind ? { documentKind: input.documentKind } : {}),
    fields: [{ key: "sectiune_1", label: "Secțiunea 1", type: "section", required: false }],
  };
  const validation = validateForPublish(placeholder);
  if (!validation.ok) {
    return { ok: false, message: "Tipul de document nu este valid.", issues: validation.issues };
  }
  const existing = await db1.query.platformFormTemplates.findFirst({
    where: eq(platformFormTemplates.key, input.key),
    columns: { id: true },
  });
  if (existing) return { ok: false, message: "Există deja un șablon cu această cheie." };
  const [row] = await db1
    .insert(platformFormTemplates)
    .values({
      key: input.key,
      kind: input.kind,
      name: input.name,
      schema: validation.schema,
      draftSchema: validation.schema,
      active: false,
    })
    .returning({ id: platformFormTemplates.id });
  return { ok: true, id: row.id };
}

export async function savePlatformDraft(input: {
  id: string;
  schema: unknown;
}): Promise<SaveResult> {
  const shape = draftShapeSchema.safeParse(input.schema);
  if (!shape.success) {
    return { ok: false, message: "Schema trimisă nu are forma unui formular." };
  }
  const updated = await db1
    .update(platformFormTemplates)
    .set({ draftSchema: shape.data })
    .where(eq(platformFormTemplates.id, input.id))
    .returning({ id: platformFormTemplates.id });
  return updated.length > 0
    ? { ok: true, id: input.id }
    : { ok: false, message: "Șablonul nu există." };
}

/**
 * Publish the draft as the next version. The same publish gate as practice
 * forms; the first publish also ACTIVATES the template (offers it to
 * practices). `mandatedChange` is the operator's §5.5 claim — see
 * savePlatformTemplate.
 */
export async function publishPlatformDraft(input: {
  id: string;
  name: string;
  mandatedChange?: boolean;
  changeNote?: string | null;
}): Promise<
  | { ok: true; version: number }
  | { ok: false; message: string; issues?: FormSchemaIssue[] }
> {
  const row = await db1.query.platformFormTemplates.findFirst({
    where: eq(platformFormTemplates.id, input.id),
  });
  if (!row) return { ok: false, message: "Șablonul nu există." };
  if (row.draftSchema === null) {
    return { ok: false, message: "Nu există modificări de publicat." };
  }
  const validation = validateForPublish(row.draftSchema);
  if (!validation.ok) {
    return {
      ok: false,
      message: "Formularul nu poate fi publicat — corectați câmpurile semnalate.",
      issues: validation.issues,
    };
  }
  const [published] = await db1
    .update(platformFormTemplates)
    .set({
      name: input.name.trim() || row.name,
      schema: validation.schema,
      draftSchema: null,
      version: sql`${platformFormTemplates.version} + 1`,
      mandatedChange: input.mandatedChange ?? false,
      changeNote: input.changeNote?.trim() || null,
      active: true,
    })
    .where(eq(platformFormTemplates.id, input.id))
    .returning({ version: platformFormTemplates.version });
  return { ok: true, version: published.version };
}
