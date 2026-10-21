import "server-only";

import { desc, eq, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { receptionConfig, receptionConfigVersions } from "@/lib/db/tier1/schema";

import { parseReceptionConfig, publishIssues, receptionConfigSchema, type ReceptionConfig } from "./schema";

// Storage for the global reception configuration (0098_reception_config.sql).
// Live calls read the ACTIVE version through a 30 s in-process cache; a read
// failure (e.g. the migration not applied yet) degrades to {} — the code
// defaults — so the phone line can never break on configuration.

const CACHE_MS = 30_000;
let cache: { at: number; value: ReceptionConfig } | null = null;

export async function readActiveReceptionConfig(): Promise<ReceptionConfig> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  let value: ReceptionConfig = {};
  try {
    const [row] = await db1
      .select({ config: receptionConfigVersions.config })
      .from(receptionConfig)
      .innerJoin(receptionConfigVersions, eq(receptionConfigVersions.id, receptionConfig.activeVersionId))
      .where(eq(receptionConfig.id, 1))
      .limit(1);
    value = parseReceptionConfig(row?.config);
  } catch (err) {
    console.error("[reception-config] active read failed, using code defaults:", err instanceof Error ? err.message : err);
  }
  cache = { at: Date.now(), value };
  return value;
}

export type ReceptionDraft = {
  config: ReceptionConfig;
  updatedAt: string;
  updatedBy: string | null;
  activeVersion: number | null;
};

async function ensureRow() {
  await db1.insert(receptionConfig).values({ id: 1 }).onConflictDoNothing();
}

export async function readReceptionDraft(): Promise<ReceptionDraft> {
  await ensureRow();
  const [row] = await db1
    .select({
      draft: receptionConfig.draft,
      updatedAt: receptionConfig.updatedAt,
      updatedBy: receptionConfig.updatedBy,
      activeVersion: receptionConfigVersions.version,
    })
    .from(receptionConfig)
    .leftJoin(receptionConfigVersions, eq(receptionConfigVersions.id, receptionConfig.activeVersionId))
    .where(eq(receptionConfig.id, 1))
    .limit(1);
  return {
    config: parseReceptionConfig(row?.draft),
    updatedAt: (row?.updatedAt ?? new Date()).toISOString(),
    updatedBy: row?.updatedBy ?? null,
    activeVersion: row?.activeVersion ?? null,
  };
}

/** Saves the draft unless someone else saved since `expectedUpdatedAt`. */
export async function saveReceptionDraft(
  config: unknown,
  expectedUpdatedAt: string,
  actor: string,
): Promise<{ ok: true; updatedAt: string } | { ok: false; reason: "invalid" | "conflict"; message: string }> {
  const parsed = receptionConfigSchema.safeParse(config);
  if (!parsed.success) {
    return { ok: false, reason: "invalid", message: parsed.error.issues[0]?.message ?? "Configurație invalidă." };
  }
  await ensureRow();
  const updated = await db1
    .update(receptionConfig)
    .set({ draft: parsed.data, updatedBy: actor })
    .where(
      // The timestamp goes in as ISO TEXT and is cast in SQL: postgres-js
      // refuses a raw Date inside a sql`` fragment (every save failed).
      sql`${receptionConfig.id} = 1 and date_trunc('milliseconds', ${receptionConfig.updatedAt}) = ${new Date(expectedUpdatedAt).toISOString()}::timestamptz`,
    )
    .returning({ updatedAt: receptionConfig.updatedAt });
  if (updated.length === 0) {
    return {
      ok: false,
      reason: "conflict",
      message: "Altcineva a salvat între timp. Reîncărcați pagina ca să vedeți ultima ciornă.",
    };
  }
  return { ok: true, updatedAt: updated[0].updatedAt.toISOString() };
}

/** Freezes the current draft as the next version and makes it active. */
export async function publishReceptionDraft(
  actor: string,
  note: string | null,
): Promise<{ ok: true; version: number; id: string } | { ok: false; issues: string[] }> {
  await ensureRow();
  return db1.transaction(async (tx) => {
    const [row] = await tx
      .select({ draft: receptionConfig.draft })
      .from(receptionConfig)
      .where(eq(receptionConfig.id, 1))
      .for("update");
    const config = parseReceptionConfig(row?.draft);
    const issues = publishIssues(config);
    if (issues.length > 0) return { ok: false as const, issues };
    const [{ max }] = await tx
      .select({ max: sql<number>`coalesce(max(${receptionConfigVersions.version}), 0)::int` })
      .from(receptionConfigVersions);
    const [v] = await tx
      .insert(receptionConfigVersions)
      .values({ version: max + 1, config, note, createdBy: actor })
      .returning({ id: receptionConfigVersions.id, version: receptionConfigVersions.version });
    await tx
      .update(receptionConfig)
      .set({ activeVersionId: v.id, updatedBy: actor })
      .where(eq(receptionConfig.id, 1));
    cache = null;
    return { ok: true as const, version: v.version, id: v.id };
  });
}

export async function listReceptionVersions() {
  return db1
    .select({
      id: receptionConfigVersions.id,
      version: receptionConfigVersions.version,
      note: receptionConfigVersions.note,
      createdBy: receptionConfigVersions.createdBy,
      createdAt: receptionConfigVersions.createdAt,
    })
    .from(receptionConfigVersions)
    .orderBy(desc(receptionConfigVersions.version))
    .limit(50);
}

/** Copies a published version into the draft (publish again to make it live). */
export async function restoreReceptionVersion(versionId: string, actor: string): Promise<boolean> {
  const [v] = await db1
    .select({ config: receptionConfigVersions.config })
    .from(receptionConfigVersions)
    .where(eq(receptionConfigVersions.id, versionId))
    .limit(1);
  if (!v) return false;
  await ensureRow();
  await db1
    .update(receptionConfig)
    .set({ draft: parseReceptionConfig(v.config), updatedBy: actor })
    .where(eq(receptionConfig.id, 1));
  return true;
}

/** The config a lab session runs: the draft being edited, or what is live. */
export async function readReceptionConfig(source: "draft" | "active"): Promise<ReceptionConfig> {
  return source === "draft" ? (await readReceptionDraft()).config : readActiveReceptionConfig();
}
