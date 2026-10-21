import { z } from "zod";

import { missingPlaceholders } from "@/lib/ai/prompts/reception";

// The phone receptionist's editable configuration (Configurare recepție,
// docs/plans/receptie-ai-v2.md §11). Every field is OPTIONAL: an absent field
// means "the text in the code" (defaults.ts), so an empty config behaves
// exactly like the receptionist before this feature. Stored as JSONB, draft
// and immutable published versions; re-validated on every read.

// Models the receptionist may run on. IDs from the current Anthropic model
// list; claude-haiku-4-5-20251001 is the code default (AI_MODEL_HAIKU).
export const RECEPTION_MODELS = [
  "claude-haiku-4-5-20251001",
  "claude-haiku-5-5",
  "claude-sonnet-5-5",
] as const;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const receptionPhrasesSchema = z
  .object({
    fallback: text(10, 600),
    handoff: text(10, 600),
    emergency: text(10, 600),
    decline: text(5, 400),
  })
  .partial()
  .strict();

export const receptionConfigSchema = z
  .object({
    basePrompt: text(200, 40_000),
    voiceAddendum: text(0, 10_000),
    openingLine: text(10, 600),
    phrases: receptionPhrasesSchema,
    model: z.enum(RECEPTION_MODELS),
    failedTurnsBeforeHandoff: z.number().int().min(1).max(5),
  })
  .partial()
  .strict();

export type ReceptionConfig = z.infer<typeof receptionConfigSchema>;
export type ReceptionPhrases = z.infer<typeof receptionPhrasesSchema>;

/** Parses stored JSON; anything invalid falls back to "all defaults". */
export function parseReceptionConfig(raw: unknown): ReceptionConfig {
  const parsed = receptionConfigSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}

/** Problems that block publishing (a draft may be saved with them). */
export function publishIssues(config: ReceptionConfig): string[] {
  const issues: string[] = [];
  if (config.basePrompt) {
    for (const p of missingPlaceholders(config.basePrompt)) {
      issues.push(`Promptul nu mai conține {{${p}}}.`);
    }
  }
  if (config.openingLine !== undefined) {
    if (!config.openingLine.includes("{{greetingName}}")) {
      issues.push("Salutul trebuie să conțină {{greetingName}}.");
    }
    // AI Act art. 50: the caller must hear that this is an automated assistant.
    if (!/asistent|automat|virtual/i.test(config.openingLine)) {
      issues.push("Salutul trebuie să spună că apelantul vorbește cu un asistent automat.");
    }
  }
  if (config.phrases?.emergency !== undefined && !/112/.test(config.phrases.emergency)) {
    issues.push("Fraza de urgență trebuie să conțină 112.");
  }
  return issues;
}
