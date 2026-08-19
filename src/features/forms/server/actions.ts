"use server";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { deriveLockedKeys, validateFork } from "@/features/forms/fork-rules";
import { canManageKind, FORM_KINDS, type FormKind } from "@/features/forms/guard";
import { archiveTemplateForContext } from "@/features/forms/server/archive";
import {
  draftShapeSchema,
  parseFormSchema,
  toFormSchemaIssues,
  validateForPublish,
  type FormSchemaIssue,
} from "@/features/forms/schema";
import {
  listStarterCatalogue,
  resolveStarter,
  type StarterOption,
} from "@/features/platform/server/formTemplates";
import { getPracticeContext } from "@/lib/auth/context";
import { trackServer } from "@/lib/analytics-server";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  templateLineage,
} from "@/lib/db/tier1/schema";

// Forms server actions (TASK-016, PRD § API — form builder). Tier1 only;
// every query filters by the caller's practiceId (tier1 has no RLS — the
// worker role sees all rows, so practice scoping lives here). Per PRD § API
// Design Philosophy every action runs: Zod-validate input → resolve Clerk
// member → authorize role → execute; failures return
// { ok: false, error: { code, message } } — never thrown across the wire.
// Server Functions are reachable by direct POST: authz is never trusted
// from the UI.

export type ActionErrorCode = "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE";
export type ActionFailure = {
  ok: false;
  error: { code: ActionErrorCode; message: string; issues?: FormSchemaIssue[] };
};

function fail(
  code: ActionErrorCode,
  message: string,
  issues?: FormSchemaIssue[],
): ActionFailure {
  return { ok: false, error: { code, message, ...(issues ? { issues } : {}) } };
}

const GONE_TEMPLATE = fail(
  "GONE",
  "Formularul nu există sau nu aparține cabinetului.",
);
const FORBIDDEN = fail(
  "FORBIDDEN",
  "Rolul dumneavoastră nu poate administra acest tip de formular.",
);

// The FR-004 trigger raises when anything UPDATEs a published version row.
// Every write that could lose that race maps it to a CONFLICT failure
// instead of throwing across the wire. Drizzle wraps driver errors, so the
// trigger message may sit anywhere on the cause chain.
function isImmutableVersionError(err: unknown): boolean {
  for (let e = err; e instanceof Error; e = e.cause) {
    if (e.message.includes("published and immutable")) return true;
  }
  return false;
}

const templateIdSchema = z.object({ templateId: z.uuid() });

type TemplateRow = typeof formTemplates.$inferSelect;

async function findTemplate(
  practiceId: string,
  templateId: string,
): Promise<TemplateRow | undefined> {
  return db1.query.formTemplates.findFirst({
    where: and(
      eq(formTemplates.id, templateId),
      eq(formTemplates.practiceId, practiceId),
    ),
  });
}

// ---------------------------------------------------------------------------
// forms.list({ kind?, cursor?, limit? }) — reads are open to every member.
// Cursor-based per PRD (limit ≤ 50): rows ordered (kind, name, id); the
// cursor is the id of the last row of the previous page.
const listSchema = z.object({
  kind: z.enum(FORM_KINDS).optional(),
  cursor: z.uuid().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export async function listTemplates(params?: z.infer<typeof listSchema>) {
  const parsed = listSchema.safeParse(params ?? {});
  if (!parsed.success) return fail("VALIDATION", "Parametri de listare invalizi.");
  const { kind, cursor, limit = 50 } = parsed.data;

  const ctx = await getPracticeContext();

  let after;
  if (cursor) {
    const row = await findTemplate(ctx.practiceId, cursor);
    if (!row) return fail("GONE", "Cursorul de paginare nu mai este valid.");
    // Keyset continuation over the (kind, name, id) ordering.
    after = sql`(${formTemplates.kind}, ${formTemplates.name}, ${formTemplates.id}) > (${row.kind}, ${row.name}, ${row.id})`;
  }

  const rows = await db1.query.formTemplates.findMany({
    where: and(
      eq(formTemplates.practiceId, ctx.practiceId),
      kind ? eq(formTemplates.kind, kind) : undefined,
      after,
    ),
    orderBy: [asc(formTemplates.kind), asc(formTemplates.name), asc(formTemplates.id)],
    limit,
  });

  return {
    ok: true as const,
    data: {
      templates: rows,
      nextCursor: rows.length === limit ? rows[rows.length - 1].id : null,
    },
  };
}

// ---------------------------------------------------------------------------
// forms.getVersion({ templateId, version? }) — omitted version → the latest
// row (the working draft if one exists, else the current published version).
const getVersionSchema = templateIdSchema.extend({
  version: z.number().int().min(1).optional(),
});

export async function getVersion(params: z.infer<typeof getVersionSchema>) {
  const parsed = getVersionSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");

  const ctx = await getPracticeContext();
  const template = await findTemplate(ctx.practiceId, parsed.data.templateId);
  if (!template) return GONE_TEMPLATE;

  const row = await db1.query.formTemplateVersions.findFirst({
    where:
      parsed.data.version === undefined
        ? eq(formTemplateVersions.templateId, template.id)
        : and(
            eq(formTemplateVersions.templateId, template.id),
            eq(formTemplateVersions.version, parsed.data.version),
          ),
    orderBy: desc(formTemplateVersions.version),
  });
  if (!row) {
    if (parsed.data.version !== undefined) {
      return fail("GONE", "Versiunea cerută nu există.");
    }
    // A blank template (created, never autosaved): its working state is an
    // empty form — the builder starts here and saveDraft creates v1.
    return {
      ok: true as const,
      data: {
        schema: { title: template.name, locale: "ro" as const, fields: [] },
        meta: {
          templateId: template.id,
          kind: template.kind as FormKind,
          name: template.name,
          status: template.status,
          currentVersion: template.currentVersion,
          source: template.source,
          draftError: template.draftError,
          version: 0,
          publishedAt: null,
          publishedBy: null,
        },
      },
    };
  }

  return {
    ok: true as const,
    data: {
      schema: row.schema,
      meta: {
        templateId: template.id,
        kind: template.kind as FormKind,
        name: template.name,
        status: template.status,
        currentVersion: template.currentVersion,
        source: template.source,
        draftError: template.draftError,
        version: row.version,
        publishedAt: row.publishedAt,
        publishedBy: row.publishedBy,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// forms.saveDraft({ templateId, schema }) — the builder's autosave. The
// working draft is the single unpublished row at current_version + 1;
// lenient envelope check only (publish is the real gate). The template row
// is locked FOR UPDATE so a concurrent publish can't bump current_version
// between the version computation and the upsert (both writers serialize on
// that lock).
const saveDraftSchema = templateIdSchema.extend({ schema: z.unknown() });

export async function saveDraft(params: z.infer<typeof saveDraftSchema>) {
  const parsed = saveDraftSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");

  const ctx = await getPracticeContext();

  const shape = draftShapeSchema.safeParse(parsed.data.schema);
  if (!shape.success) {
    return fail(
      "VALIDATION",
      "Schema trimisă nu are forma unui formular.",
      toFormSchemaIssues(shape.error),
    );
  }

  try {
    return await db1.transaction(async (tx) => {
      const [template] = await tx
        .select()
        .from(formTemplates)
        .where(
          and(
            eq(formTemplates.id, parsed.data.templateId),
            eq(formTemplates.practiceId, ctx.practiceId),
          ),
        )
        .for("update");
      if (!template) return GONE_TEMPLATE;
      if (!canManageKind(ctx, template.kind as FormKind)) {
        return FORBIDDEN;
      }

      await tx
        .insert(formTemplateVersions)
        .values({
          templateId: template.id,
          version: template.currentVersion + 1,
          schema: shape.data,
        })
        .onConflictDoUpdate({
          target: [formTemplateVersions.templateId, formTemplateVersions.version],
          set: { schema: shape.data },
        });

      // A manual save supersedes any AI-drafting failure (US-002 edge).
      if (template.draftError !== null) {
        await tx
          .update(formTemplates)
          .set({ draftError: null })
          .where(eq(formTemplates.id, template.id));
      }

      return { ok: true as const };
    });
  } catch (err) {
    if (isImmutableVersionError(err)) {
      return fail("CONFLICT", "Versiunea a fost publicată între timp — reîncărcați formularul.");
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// forms.publish({ templateId }) — validates the working draft against the
// full FormSchema contract, then marks the version row published — its final
// permitted UPDATE; the FR-004 trigger seals it — and bumps the template.
// Everything (lock → read draft → validate → seal → bump) happens inside one
// transaction with the template row locked FOR UPDATE, so a concurrent
// saveDraft or second publish serializes behind it instead of racing.
export async function publish(params: z.infer<typeof templateIdSchema>) {
  const parsed = templateIdSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");

  const ctx = await getPracticeContext();

  try {
    return await db1.transaction(async (tx) => {
      const [template] = await tx
        .select()
        .from(formTemplates)
        .where(
          and(
            eq(formTemplates.id, parsed.data.templateId),
            eq(formTemplates.practiceId, ctx.practiceId),
          ),
        )
        .for("update");
      if (!template) return GONE_TEMPLATE;
      if (!canManageKind(ctx, template.kind as FormKind)) {
        return FORBIDDEN;
      }

      const draftVersion = template.currentVersion + 1;
      const [draft] = await tx
        .select()
        .from(formTemplateVersions)
        .where(
          and(
            eq(formTemplateVersions.templateId, template.id),
            eq(formTemplateVersions.version, draftVersion),
          ),
        )
        .for("update");
      if (!draft || draft.publishedAt !== null) {
        return fail(
          "CONFLICT",
          "Nu există o schiță de publicat — salvați mai întâi modificările.",
        );
      }

      const validation = validateForPublish(draft.schema);
      if (!validation.ok) {
        return fail(
          "VALIDATION",
          "Formularul nu poate fi publicat — corectați câmpurile semnalate.",
          validation.issues,
        );
      }

      // 🔴 W8 — the extension rule (spec §5.3): a fork may ADD, never weaken.
      //
      // Enforced at PUBLISH rather than at save, deliberately. A half-built
      // draft legitimately passes through states that violate the rule — a
      // field is deleted and re-added while reordering, an option list is
      // emptied before being refilled — and blocking autosave on those would
      // make the builder unusable while protecting nothing: an unpublished
      // draft has never been filled by anyone. Publishing is the moment a
      // schema becomes the extraction contract and starts collecting patient
      // answers, and that is the moment the inherited core must still be
      // intact.
      if (template.lockedFieldKeys.length > 0 && template.sourceStarterKey) {
        const origin = await resolveStarter(template.sourceStarterKey);
        const originSchema = origin ? parseFormSchema(origin.schema) : null;
        if (originSchema?.success) {
          const fork = validateFork({
            original: originSchema.data,
            candidate: validation.schema,
            // The STORED lock list, never recomputed from the origin. If it
            // were recomputed, a fork could weaken a field in one save (so it
            // is no longer safety-typed, hence no longer "core") and remove it
            // in the next, each step passing on its own.
            lockedKeys: template.lockedFieldKeys,
          });
          if (!fork.ok) {
            return fail(
              "VALIDATION",
              "Formularul nu poate fi publicat — nucleul moștenit din biblioteca platformei nu poate fi slăbit.",
              fork.violations.map((v) => ({
                path: `fields.${v.fieldKey}`,
                message: v.message,
              })),
            );
          }
        }
      }

      await tx
        .update(formTemplateVersions)
        .set({
          schema: validation.schema, // trimmed, parsed form — what extraction sees
          publishedAt: new Date(),
          publishedBy: ctx.memberId,
        })
        .where(eq(formTemplateVersions.id, draft.id));
      await tx
        .update(formTemplates)
        .set({ currentVersion: draftVersion, status: "active" })
        .where(eq(formTemplates.id, template.id));

      // Funnel event (TASK-081): forms are the extraction contract —
      // publishing one is an activation milestone. Kind + version only.
      await trackServer("form_published", {
        practiceId: ctx.practiceId,
        kind: template.kind,
        version: draftVersion,
      });

      return { ok: true as const, data: { version: draftVersion } };
    });
  } catch (err) {
    if (isImmutableVersionError(err)) {
      return fail("CONFLICT", "Versiunea a fost publicată între timp — reîncărcați formularul.");
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// forms.archive({ templateId }) — retire a template (TASK-077, PRD § Edge
// Cases — Forms: "Template archived while assigned to a visit type → block
// archive until visit type reassigned"). Archived templates keep every
// version (historical visits render against their snapshotted schema); they
// just stop being assignable/current. The visit-type check and the status
// flip run in one transaction with the template row locked, so a concurrent
// assignment cannot slip between check and archive.

export async function archiveTemplate(params: z.infer<typeof templateIdSchema>) {
  const parsed = templateIdSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");

  const ctx = await getPracticeContext();
  const result = await archiveTemplateForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: { alreadyArchived: result.alreadyArchived } };
}

// ---------------------------------------------------------------------------
// forms.createFromStarter({ starterKey }) — copies a starter into a NEW
// draft template (v1 unpublished): the practice always reviews before
// publishing (FR-005).
const starterSchema = z.object({ starterKey: z.string().min(1).max(64) });

export async function createFromStarter(params: z.infer<typeof starterSchema>) {
  const parsed = starterSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");

  const ctx = await getPracticeContext();
  // Platform-managed defaults override the code STARTERS by key (W2);
  // either way the schema is SNAPSHOTTED into the practice below.
  const starter = await resolveStarter(parsed.data.starterKey);
  if (!starter) return fail("GONE", "Șablonul cerut nu există.");
  if (!canManageKind(ctx, starter.kind)) return FORBIDDEN;

  // W8: the fork's inherited core. Derived from the starter schema rather than
  // hand-listed, so a new platform template cannot ship with an empty lock list
  // by omission — it is exactly the fields §5.3 protects (safety-typed, and
  // legalCore consent wording).
  const parsedStarter = parseFormSchema(starter.schema);
  const lockedFieldKeys = parsedStarter.success
    ? deriveLockedKeys(parsedStarter.data)
    : [];

  const templateId = await db1.transaction(async (tx) => {
    const [template] = await tx
      .insert(formTemplates)
      .values({
        practiceId: ctx.practiceId,
        kind: starter.kind,
        name: starter.name,
        source: "starter_template",
        sourceStarterKey: parsed.data.starterKey,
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
      sourceStarterKey: parsed.data.starterKey,
      forkedFromVersion: starter.version,
      upstreamVersionSeen: starter.version,
    });
    return template.id;
  });

  return { ok: true as const, data: { templateId } };
}

// ---------------------------------------------------------------------------
// forms.create — blank template for the builder's "create new" menu (PRD
// § UI/UX: "create-new menu (blank / from starter / from upload)"; the
// upload source is TASK-021).
const createSchema = z.object({
  kind: z.enum(FORM_KINDS),
  name: z.string().trim().min(1, "Numele formularului este obligatoriu.").max(160),
});

export async function createTemplate(params: z.infer<typeof createSchema>) {
  const parsed = createSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", "Numele sau tipul formularului este invalid.");
  }

  const ctx = await getPracticeContext();
  if (!canManageKind(ctx, parsed.data.kind)) return FORBIDDEN;

  const [template] = await db1
    .insert(formTemplates)
    .values({
      practiceId: ctx.practiceId,
      kind: parsed.data.kind,
      name: parsed.data.name,
    })
    .returning({ id: formTemplates.id });

  return { ok: true as const, data: { templateId: template.id } };
}

// The merged starter catalogue (platform defaults + code fallbacks) for the
// create dialog. Read-only, any member.
//
// W6: ordered by the CALLER's specialty — their own templates first, then
// everything else. The member's own specialty wins over the practice's,
// because a multi-specialty cabinet has one practice specialty and several
// physicians. Ordering only: nothing is hidden (§6).
export async function listStarters(): Promise<StarterOption[]> {
  const ctx = await getPracticeContext();
  const [row] = await db1
    .select({ member: members.specialty, practice: practices.specialty })
    .from(members)
    .innerJoin(practices, eq(practices.id, members.practiceId))
    .where(eq(members.id, ctx.memberId))
    .limit(1);
  return listStarterCatalogue(row?.member ?? row?.practice ?? null);
}
