"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  deleteVoiceById,
  insertVoice,
  voiceExists,
} from "@/features/assistant/server/voiceStore";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";

// Voice catalog management (Platform → Baze de date → Voci). superAdmin-only
// (the `databases` reference-data capability). Voice IDs are non-secret
// ElevenLabs identifiers.

async function requireDatabasesCap(): Promise<boolean> {
  const ctx = await getPlatformContext();
  return !!ctx && platformCaps(ctx).databases;
}

const addSchema = z.object({
  voiceId: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  gender: z.enum(["female", "male"]),
  description: z.string().trim().max(255),
});

export async function addVoice(input: z.infer<typeof addSchema>) {
  if (!(await requireDatabasesCap())) {
    return { ok: false as const, message: "Acces doar pentru superadmin." };
  }
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Verificați câmpurile." };
  }
  if (await voiceExists(parsed.data.voiceId)) {
    return { ok: false as const, message: "Acest voice id există deja." };
  }
  await insertVoice(parsed.data);
  revalidatePath("/platform/databases");
  return { ok: true as const };
}

const removeSchema = z.object({ id: z.uuid() });

export async function removeVoice(input: z.infer<typeof removeSchema>) {
  if (!(await requireDatabasesCap())) {
    return { ok: false as const, message: "Acces doar pentru superadmin." };
  }
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  await deleteVoiceById(parsed.data.id);
  revalidatePath("/platform/databases");
  return { ok: true as const };
}
