import { z } from "zod";

import { MERGE_FIELDS, type MergeField } from "@/features/patients/merge";

// What «Unește fișele» sends (spec #1, D16). Kept apart from merge.ts so the
// merge screen does not ship the validator to the browser.

const FIELD_NAMES = MERGE_FIELDS.map(([f]) => f) as [MergeField, ...MergeField[]];

/**
 * The choices name only the fields where both records differ — usually none —
 * so every key is optional (z.partialRecord: a z.record with an enum key is
 * exhaustive in Zod 4).
 */
export const mergeInputSchema = z.object({
  keepId: z.uuid(),
  absorbId: z.uuid(),
  choices: z.partialRecord(z.enum(FIELD_NAMES), z.enum(["keep", "absorb"])),
  typedName: z.string().max(200),
});
