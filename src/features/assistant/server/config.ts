import "server-only";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { db1 } from "@/lib/db/tier1/client";
import { assistantConfig } from "@/lib/db/tier1/schema";

// Assistant per-member config (TASK-099, spec §3.5). Non-PHI, member-scoped
// in code (the actions layer only ever passes ctx.memberId). Defaults are
// the plain, unconfigured assistant — persona is opt-in (TASK-105).

export const configSchema = z.object({
  assistantName: z.string().trim().min(1).max(40),
  voiceId: z.string().trim().max(64).nullable(),
  activationMode: z.enum(["push_to_talk", "continuous"]),
  spokenPhi: z.boolean(),
  // Romanian address is gendered and nothing in the schema records gender, so
  // this is stated by the doctor rather than guessed from their name (0055).
  honorific: z.enum(["none", "domn", "doamna"]),
});

export type AssistantConfig = z.infer<typeof configSchema>;

export const DEFAULT_CONFIG: AssistantConfig = {
  assistantName: "NeuralMed",
  voiceId: null,
  activationMode: "push_to_talk",
  spokenPhi: false,
  honorific: "none",
};

export async function getAssistantConfig(
  memberId: string,
): Promise<AssistantConfig> {
  const [row] = await db1
    .select({
      assistantName: assistantConfig.assistantName,
      voiceId: assistantConfig.voiceId,
      activationMode: assistantConfig.activationMode,
      spokenPhi: assistantConfig.spokenPhi,
      honorific: assistantConfig.honorific,
    })
    .from(assistantConfig)
    .where(eq(assistantConfig.memberId, memberId))
    .limit(1);
  if (!row) return DEFAULT_CONFIG;
  const parsed = configSchema.safeParse(row);
  return parsed.success ? parsed.data : DEFAULT_CONFIG;
}

export async function saveAssistantConfig(
  memberId: string,
  input: AssistantConfig,
): Promise<AssistantConfig> {
  const config = configSchema.parse(input);
  await db1
    .insert(assistantConfig)
    .values({ memberId, ...config })
    .onConflictDoUpdate({
      target: assistantConfig.memberId,
      set: { ...config },
    });
  return config;
}
