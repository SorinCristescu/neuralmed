"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { resolveAnomaly } from "@/features/medicines/server/anomalies";
import { setPinned } from "@/features/medicines/server/formulary";
import { getPracticeContext } from "@/lib/auth/context";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { platformCaps } from "@/lib/auth/platform-capabilities";

// Clerk+Zod boundary over the anomaly queue core. The queue is
// platform-global, so beyond authentication we gate on the platform
// `databases` capability (superAdmin-only) — practice admin is NOT enough.

const resolveSchema = z.object({
  anomalyId: z.uuid(),
  decision: z.enum(["apply", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export async function resolveMedicinesAnomaly(
  input: z.infer<typeof resolveSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  try {
    const ctx = await getPlatformContext();
    if (!ctx || !platformCaps(ctx).databases) {
      return { ok: false, error: "Doar administratorul platformei poate rezolva anomalii." };
    }
    const result = await resolveAnomaly(ctx.clerkUserId, parsed.data);
    revalidatePath("/platform/databases");
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "Acțiunea a eșuat." };
  }
}

const pinSchema = z.object({
  cimCode: z.string().trim().min(1).max(40),
  pinned: z.boolean(),
  scope: z.enum(["personal", "practice"]).default("personal"),
});

// Pin/unpin a medicine in the formulary (brief §7.4). A pin is curation that
// outranks both usage and the specialty heuristic — never a filter.
export async function pinMedicine(
  input: z.infer<typeof pinSchema>,
): Promise<{ ok: boolean }> {
  const parsed = pinSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    const ctx = await getPracticeContext();
    await setPinned(
      ctx.practiceId,
      parsed.data.scope === "practice" ? null : ctx.memberId,
      parsed.data.cimCode,
      parsed.data.pinned,
    );
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
