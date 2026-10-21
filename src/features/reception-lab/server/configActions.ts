"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { RECEPTION_CONFIG_DEFAULTS, type ResolvedReceptionConfig } from "@/features/reception/config/defaults";
import { RECEPTION_MODELS, publishIssues, type ReceptionConfig } from "@/features/reception/config/schema";
import {
  listReceptionVersions,
  publishReceptionDraft,
  readReceptionDraft,
  restoreReceptionVersion,
  saveReceptionDraft,
} from "@/features/reception/config/store";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { logPlatformAction } from "@/lib/db/audit/log";

// Configurare recepție → Configurare: edit the global reception config
// (draft → publish → versions → restore into draft). superAdmin-only.
// Drafts are not audited (autosave); publish and restore are.

const PATH = "/platform/reception";
type Fail = { ok: false; message: string };
const FORBIDDEN: Fail = { ok: false, message: "Acces doar pentru administratorii platformei." };

async function requireReception(): Promise<string | null> {
  const ctx = await getPlatformContext();
  return ctx && platformCaps(ctx).reception ? ctx.clerkUserId : null;
}

export type ReceptionEditor = {
  draft: ReceptionConfig;
  updatedAt: string;
  updatedBy: string | null;
  activeVersion: number | null;
  defaults: ResolvedReceptionConfig;
  models: readonly string[];
  issues: string[];
  versions: { id: string; version: number; note: string | null; createdBy: string; createdAt: string }[];
};

export async function getReceptionEditor(): Promise<ReceptionEditor | null> {
  if (!(await requireReception())) return null;
  const [draft, versions] = await Promise.all([readReceptionDraft(), listReceptionVersions()]);
  return {
    draft: draft.config,
    updatedAt: draft.updatedAt,
    updatedBy: draft.updatedBy,
    activeVersion: draft.activeVersion,
    defaults: RECEPTION_CONFIG_DEFAULTS,
    models: RECEPTION_MODELS,
    issues: publishIssues(draft.config),
    versions: versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
  };
}

export async function saveReceptionDraftAction(
  config: unknown,
  expectedUpdatedAt: string,
): Promise<{ ok: true; updatedAt: string; issues: string[] } | Fail> {
  const actor = await requireReception();
  if (!actor) return FORBIDDEN;
  if (typeof expectedUpdatedAt !== "string" || Number.isNaN(Date.parse(expectedUpdatedAt))) {
    return { ok: false, message: "Date invalide." };
  }
  const res = await saveReceptionDraft(config, expectedUpdatedAt, actor);
  if (!res.ok) return { ok: false, message: res.message };
  return { ok: true, updatedAt: res.updatedAt, issues: publishIssues(config as ReceptionConfig) };
}

const noteSchema = z.string().trim().max(300).nullable();

export async function publishReceptionConfigAction(
  note: string | null,
): Promise<{ ok: true; version: number } | (Fail & { issues?: string[] })> {
  const actor = await requireReception();
  if (!actor) return FORBIDDEN;
  const parsed = noteSchema.safeParse(note);
  if (!parsed.success) return { ok: false, message: "Nota e prea lungă." };
  const res = await publishReceptionDraft(actor, parsed.data || null);
  if (!res.ok) return { ok: false, message: "Ciorna nu poate fi publicată.", issues: res.issues };
  await logPlatformAction({
    actorClerkId: actor,
    action: "reception_config.confirm",
    resourceType: "reception_config",
    resourceId: res.id,
  });
  revalidatePath(PATH);
  return { ok: true, version: res.version };
}

export async function restoreReceptionVersionAction(versionId: string): Promise<{ ok: true } | Fail> {
  const actor = await requireReception();
  if (!actor) return FORBIDDEN;
  if (!z.string().uuid().safeParse(versionId).success) return { ok: false, message: "Date invalide." };
  const found = await restoreReceptionVersion(versionId, actor);
  if (!found) return { ok: false, message: "Versiunea nu există." };
  await logPlatformAction({
    actorClerkId: actor,
    action: "reception_config.write",
    resourceType: "reception_config",
    resourceId: versionId,
  });
  revalidatePath(PATH);
  return { ok: true };
}
