"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  isMedicinesOperator,
  resolveAnomaly,
} from "@/features/medicines/server/anomalies";
import { getPracticeContext } from "@/lib/auth/context";

// Clerk+Zod boundary over the anomaly queue core. The queue is
// platform-global, so beyond authentication we gate on the operator list
// (MEDICINES_ADMIN_CLERK_IDS) — practice admin is NOT enough.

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
    const ctx = await getPracticeContext();
    if (!isMedicinesOperator(ctx.clerkUserId)) {
      return { ok: false, error: "Doar operatorul platformei poate rezolva anomalii." };
    }
    const result = await resolveAnomaly(ctx.clerkUserId!, parsed.data);
    revalidatePath("/medications");
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "Acțiunea a eșuat." };
  }
}
