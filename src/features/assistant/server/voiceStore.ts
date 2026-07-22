import "server-only";

import { asc, eq, isNotNull, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { assistantConfig, voices } from "@/lib/db/tier1/schema";
import type { Voice, VoiceGender } from "@/features/assistant/voices";

// Data layer for tier1.voices (no auth — callers gate: physician reads for the
// picker, superAdmin for management). The ElevenLabs voice_id is the natural
// key that assistant_config.voice_id references.

export type VoiceRow = Voice & { id: string };
export type VoiceWithUsage = VoiceRow & { usageCount: number };

function toVoice(r: {
  id: string;
  voiceId: string;
  name: string;
  gender: string;
  description: string;
}): VoiceRow {
  return {
    id: r.id,
    voiceId: r.voiceId,
    name: r.name,
    gender: r.gender as VoiceGender,
    description: r.description,
  };
}

// Ordered catalog for the doctor picker.
export async function listVoices(): Promise<VoiceRow[]> {
  const rows = await db1
    .select()
    .from(voices)
    .orderBy(asc(voices.sortOrder), asc(voices.name));
  return rows.map(toVoice);
}

export async function voiceExists(voiceId: string): Promise<boolean> {
  const [row] = await db1
    .select({ id: voices.id })
    .from(voices)
    .where(eq(voices.voiceId, voiceId))
    .limit(1);
  return !!row;
}

// Catalog + how many doctors have each voice selected (assistant_config).
export async function listVoicesWithUsage(): Promise<VoiceWithUsage[]> {
  const [rows, usage] = await Promise.all([
    listVoices(),
    db1
      .select({
        voiceId: assistantConfig.voiceId,
        n: sql<number>`count(*)::int`,
      })
      .from(assistantConfig)
      .where(isNotNull(assistantConfig.voiceId))
      .groupBy(assistantConfig.voiceId),
  ]);
  const counts = new Map(usage.map((u) => [u.voiceId, Number(u.n)]));
  return rows.map((r) => ({ ...r, usageCount: counts.get(r.voiceId) ?? 0 }));
}

export async function insertVoice(input: {
  voiceId: string;
  name: string;
  gender: VoiceGender;
  description: string;
}): Promise<void> {
  const [{ max }] = await db1
    .select({ max: sql<number>`coalesce(max(${voices.sortOrder}), 0)::int` })
    .from(voices);
  await db1.insert(voices).values({ ...input, sortOrder: Number(max) + 1 });
}

export async function deleteVoiceById(id: string): Promise<void> {
  await db1.delete(voices).where(eq(voices.id, id));
}
