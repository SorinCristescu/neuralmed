import { z } from "zod";

import { CNAS_CONTRACT_TYPES, type CnasDetails } from "@/features/cnas/details";

// tier1.practices.cnas_details parser, server side (kept out of details.ts so
// the client bundle has no zod). Checked against the CnasDetails type.
export const cnasDetailsSchema = z.object({
  cui: z
    .string()
    .trim()
    .max(20)
    .regex(/^(RO)?\d{2,10}$|^$/i, "CUI-ul are 2–10 cifre, opțional cu prefixul RO.")
    .default(""),
  // County health insurance house code, e.g. "CJ", "B" (CASMB), "AOPSNAJ".
  casCode: z.string().trim().toUpperCase().max(10).default(""),
  contractNumber: z.string().trim().max(60).default(""),
  contractType: z
    .enum(CNAS_CONTRACT_TYPES.map((t) => t.value) as [string, ...string[]])
    .or(z.literal(""))
    .default(""),
  environment: z.enum(["test", "prod"]).default("test"),
});

cnasDetailsSchema satisfies z.ZodType<CnasDetails, unknown>;
