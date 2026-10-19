import { z } from "zod";

// tier1.practices.cnas_details (0002). The practice's CNAS contract data.
// Older rows hold only { contractNumber, cui }; every newer key defaults, so
// they still parse.
//
// The CAS activation key (licence series) is deliberately NOT here: it is a
// CNAS login credential and stays in the local agent (signing plan, Q6).

export const CNAS_CONTRACT_TYPES = [
  { value: "medicina_familiei", label: "Medicină de familie" },
  { value: "ambulatoriu_clinic", label: "Ambulatoriu de specialitate clinic" },
  { value: "paraclinic", label: "Paraclinic" },
  { value: "stomatologie", label: "Stomatologie" },
] as const;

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

export type CnasDetails = z.infer<typeof cnasDetailsSchema>;
