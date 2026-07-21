"use server";

import { z } from "zod";

import {
  getTriageSettingsForContext,
  saveTriageSettingsForContext,
  type TriageSettingsView,
} from "@/features/reception/server/triageSettings";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Reception settings actions (TASK-083). Admin-only — urgency keywords are
// operational safety configuration.

export async function getTriageSettings(): Promise<TriageSettingsView | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;
  return getTriageSettingsForContext(ctx);
}

const saveSchema = z.object({
  extraKeywords: z.array(z.string().max(200)).max(200),
  removedSeeded: z.array(z.string().max(200)).max(200),
});

export async function saveTriageSettings(input: z.infer<typeof saveSchema>) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return {
      ok: false as const,
      error: {
        code: "FORBIDDEN" as const,
        message: "Doar administratorul modifică cuvintele-cheie de urgență.",
      },
    };
  }
  return saveTriageSettingsForContext(ctx, parsed.data);
}
