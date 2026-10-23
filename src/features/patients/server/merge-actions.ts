"use server";

import { z } from "zod";

import { MERGE_FIELDS } from "@/features/patients/merge";
import { mergePatientsForContext, type MergeResult } from "@/features/patients/server/merge";
import { getPracticeContext } from "@/lib/auth/context";

// «Unește fișele» (spec #1, D16). The role, the cabinet and the typed name are
// checked in mergePatientsForContext; the database checks them again.

const fieldNames = MERGE_FIELDS.map(([f]) => f) as [string, ...string[]];
const schema = z.object({
  keepId: z.uuid(),
  absorbId: z.uuid(),
  choices: z.record(z.enum(fieldNames), z.enum(["keep", "absorb"])),
  typedName: z.string().max(200),
});

export async function mergePatients(input: z.infer<typeof schema>): Promise<MergeResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "VALIDATION", error: "Date invalide." };
  const ctx = await getPracticeContext();
  return mergePatientsForContext(ctx, parsed.data);
}
