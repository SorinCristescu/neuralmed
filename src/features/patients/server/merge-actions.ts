"use server";

import type { z } from "zod";

import { mergeInputSchema } from "@/features/patients/merge-input";
import { mergePatientsForContext, type MergeResult } from "@/features/patients/server/merge";
import { getPracticeContext } from "@/lib/auth/context";

// «Unește fișele» (spec #1, D16). The role, the cabinet and the typed name are
// checked in mergePatientsForContext; the database checks them again.

export async function mergePatients(input: z.infer<typeof mergeInputSchema>): Promise<MergeResult> {
  const parsed = mergeInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "VALIDATION", error: "Date invalide." };
  const ctx = await getPracticeContext();
  return mergePatientsForContext(ctx, parsed.data);
}
