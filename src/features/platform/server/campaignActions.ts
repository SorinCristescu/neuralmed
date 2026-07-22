"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  addActivity,
  addOptOut,
  getTarget,
  importTargets,
  listTargets,
  PIPELINE_STATUSES,
  setTargetStatus,
  upsertTarget,
} from "@/features/platform/server/campaigns";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";
import { platformStaff } from "@/lib/db/tier1/schema";
import { eq } from "drizzle-orm";

// Campaign actions (W4 — TASK-112/113). Gate: the `campaigns` cap
// (marketer + superAdmin). The compliance mechanics (opt-out refusal,
// append-only log) live in campaigns.ts — these wrappers only authenticate
// and resolve the acting staff member's display name for the touch log.

async function requireCampaigns(): Promise<{ actor: string } | null> {
  const ctx = await getPlatformContext();
  if (!ctx || !platformCaps(ctx).campaigns) return null;
  if (ctx.isSuperAdmin) return { actor: "superAdmin" };
  const row = await db1.query.platformStaff.findFirst({
    where: eq(platformStaff.clerkUserId, ctx.clerkUserId),
    columns: { email: true },
  });
  return { actor: row?.email ?? ctx.clerkUserId };
}

const FORBIDDEN = { ok: false as const, message: "Acces doar pentru marketing." };

const filterSchema = z.object({
  q: z.string().max(120).optional(),
  status: z.string().max(20).optional(),
  judet: z.string().max(60).optional(),
});

export async function getCampaignTargets(input?: z.infer<typeof filterSchema>) {
  const auth = await requireCampaigns();
  if (!auth) return null;
  const parsed = filterSchema.safeParse(input ?? {});
  return listTargets(parsed.success ? parsed.data : {});
}

export async function getCampaignTarget(id: string) {
  const auth = await requireCampaigns();
  if (!auth || !z.uuid().safeParse(id).success) return null;
  return getTarget(id);
}

const upsertSchema = z.object({
  denumire: z.string().trim().min(2).max(255),
  cui: z.string().trim().min(2).max(20),
  specialitate: z.string().max(100).nullable().optional(),
  judet: z.string().max(60).nullable().optional(),
  oras: z.string().max(120).nullable().optional(),
  adresa: z.string().max(255).nullable().optional(),
  telefonReceptie: z.string().max(32).nullable().optional(),
  emailCabinet: z.string().max(255).nullable().optional(),
  inContractCnas: z.boolean().nullable().optional(),
  sursa: z.string().trim().min(2).max(60),
  notes: z.string().max(4000).nullable().optional(),
});

export async function saveCampaignTarget(input: z.infer<typeof upsertSchema>) {
  const auth = await requireCampaigns();
  if (!auth) return FORBIDDEN;
  const parsed = upsertSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const result = await upsertTarget(parsed.data);
  revalidatePath("/platform/campaigns");
  return { ok: true as const, id: result.id, created: result.created };
}

const statusSchema = z.object({
  id: z.uuid(),
  status: z.enum(PIPELINE_STATUSES),
});

export async function changeTargetStatus(input: z.infer<typeof statusSchema>) {
  const auth = await requireCampaigns();
  if (!auth) return FORBIDDEN;
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const result = await setTargetStatus(parsed.data.id, parsed.data.status, auth.actor);
  if (!result.ok) {
    return {
      ok: false as const,
      message:
        result.reason === "opted_out"
          ? "Cabinetul figurează în registrul de opt-out — contactarea este blocată."
          : "Tranziția nu a putut fi aplicată.",
    };
  }
  revalidatePath("/platform/campaigns");
  return { ok: true as const };
}

const activitySchema = z.object({
  targetId: z.uuid(),
  kind: z.enum(["nota", "apel", "email", "intalnire", "demo"]),
  summary: z.string().trim().min(2).max(500),
});

export async function logCampaignActivity(input: z.infer<typeof activitySchema>) {
  const auth = await requireCampaigns();
  if (!auth) return FORBIDDEN;
  const parsed = activitySchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  await addActivity(
    parsed.data.targetId,
    parsed.data.kind,
    parsed.data.summary,
    auth.actor,
  );
  revalidatePath("/platform/campaigns");
  return { ok: true as const };
}

const optOutSchema = z.object({
  kind: z.enum(["cui", "phone", "email"]),
  value: z.string().trim().min(3).max(255),
  reason: z.string().max(160).optional(),
});

export async function registerOptOut(input: z.infer<typeof optOutSchema>) {
  const auth = await requireCampaigns();
  if (!auth) return FORBIDDEN;
  const parsed = optOutSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  await addOptOut(parsed.data);
  revalidatePath("/platform/campaigns");
  return { ok: true as const };
}

const importSchema = z.object({
  csv: z.string().min(10).max(2_000_000),
  sursa: z.string().trim().min(2).max(60),
});

export async function importCampaignTargets(input: z.infer<typeof importSchema>) {
  const auth = await requireCampaigns();
  if (!auth) return FORBIDDEN;
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const result = await importTargets(parsed.data.csv, parsed.data.sursa);
  revalidatePath("/platform/campaigns");
  return { ok: true as const, ...result };
}
