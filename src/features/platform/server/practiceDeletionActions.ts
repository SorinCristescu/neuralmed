"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { logPlatformAction } from "@/lib/db/audit/log";

import { confirmationMatches, type DeletionPreview, type DeletionStep } from "../practiceDeletionShape";
import { deletePracticeEverywhere, deletionPreview } from "./practiceDeletion";

// Platformă → Clienți → cabinet → «Șterge cabinetul» (0104). superAdmin only
// (the `databases` capability, like every other irreversible platform act).
// The server re-reads the name; what the dialog sent is never trusted.

const idSchema = z.object({ practiceId: z.uuid() });
const deleteSchema = idSchema.extend({ confirmName: z.string().max(300) });

async function superAdmin(): Promise<string | null> {
  const ctx = await getPlatformContext();
  return ctx && platformCaps(ctx).databases ? ctx.clerkUserId : null;
}

const DENIED = "Doar superAdmin poate șterge un cabinet.";

export async function previewPracticeDeletion(
  input: z.infer<typeof idSchema>,
): Promise<{ ok: true; preview: DeletionPreview } | { ok: false; message: string }> {
  if (!(await superAdmin())) return { ok: false, message: DENIED };
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const preview = await deletionPreview(parsed.data.practiceId);
  return preview ? { ok: true, preview } : { ok: false, message: "Cabinetul nu mai există." };
}

export async function deletePractice(
  input: z.infer<typeof deleteSchema>,
): Promise<{ ok: true; name: string; steps: DeletionStep[] } | { ok: false; message: string }> {
  const actor = await superAdmin();
  if (!actor) return { ok: false, message: DENIED };
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const { practiceId, confirmName } = parsed.data;

  const preview = await deletionPreview(practiceId);
  if (!preview) return { ok: false, message: "Cabinetul nu mai există." };
  if (!confirmationMatches(confirmName, preview.name)) {
    return { ok: false, message: "Numele tastat nu este numele cabinetului." };
  }

  const outcome = await deletePracticeEverywhere(practiceId);
  if (!outcome.ok) return outcome;

  await logPlatformAction({
    actorClerkId: actor,
    action: "practice.delete",
    resourceType: "practice",
    resourceId: practiceId,
  });
  revalidatePath("/platform/clients");
  return outcome;
}
