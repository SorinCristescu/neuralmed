"use server";

import { z } from "zod";

import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import {
  configSchema,
  getAssistantConfig,
  saveAssistantConfig,
  type AssistantConfig,
} from "@/features/assistant/server/config";
import { listVoices } from "@/features/assistant/server/voiceStore";
import type { Voice } from "@/features/assistant/voices";

// Assistant settings request wrappers (TASK-099). Physician-only (the
// assistant is a physician tool) and strictly self-scoped: the memberId is
// ALWAYS the caller's own — a member can never read or write a colleague's
// assistant config.

export async function getMyAssistantConfig(): Promise<AssistantConfig | null> {
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return null;
  return getAssistantConfig(ctx.memberId);
}

// Voice catalog for the picker (Profile → Preferințe). Physician-only, like
// the rest of the assistant surface.
export async function getAssistantVoices(): Promise<Voice[]> {
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return [];
  return listVoices();
}

export async function saveMyAssistantConfig(
  input: z.infer<typeof configSchema>,
): Promise<{ ok: true; config: AssistantConfig } | { ok: false; error: string }> {
  const parsed = configSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) {
    return { ok: false, error: "Asistentul este disponibil doar medicilor." };
  }
  const config = await saveAssistantConfig(ctx.memberId, parsed.data);
  return { ok: true, config };
}
