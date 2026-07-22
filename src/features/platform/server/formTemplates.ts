import "server-only";

import { eq } from "drizzle-orm";

import { STARTERS } from "@/features/forms/starters";
import {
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
  active: boolean;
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
    active: r.active,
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
    })
    .onConflictDoUpdate({
      target: platformFormTemplates.key,
      set: { kind: input.kind, name: input.name, schema: validation.schema },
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

export type StarterOption = { key: string; kind: FormKind; name: string };

export async function listStarterCatalogue(): Promise<StarterOption[]> {
  const rows = await db1.query.platformFormTemplates.findMany({
    columns: { key: true, kind: true, name: true, active: true },
  });
  const byKey = new Map<string, StarterOption>();
  for (const [key, starter] of Object.entries(STARTERS)) {
    byKey.set(key, { key, kind: starter.kind, name: starter.name });
  }
  for (const row of rows) {
    if (row.active) {
      byKey.set(row.key, { key: row.key, kind: row.kind as FormKind, name: row.name });
    } else {
      // Kill-switch: an inactive platform row hides the key entirely,
      // INCLUDING its code fallback — list and resolveStarter agree.
      byKey.delete(row.key);
    }
  }
  return [...byKey.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
  );
}

export async function resolveStarter(
  key: string,
): Promise<{ kind: FormKind; name: string; schema: unknown } | null> {
  const row = await db1.query.platformFormTemplates.findFirst({
    where: eq(platformFormTemplates.key, key),
  });
  if (row && row.active) {
    return { kind: row.kind as FormKind, name: row.name, schema: row.schema };
  }
  if (!row && Object.hasOwn(STARTERS, key)) {
    const starter = STARTERS[key];
    return { kind: starter.kind, name: starter.name, schema: starter.schema };
  }
  // An INACTIVE platform row deliberately shadows its code fallback.
  return null;
}
