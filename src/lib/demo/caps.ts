import "server-only";

import { and, eq, gte, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { voiceUsage } from "@/lib/db/tier1/schema";
import { isDemo } from "@/lib/demo/mode";

// Daily AI spending cap for the demo scribe (docs/plans/cabinet-demo.md
// §Step 7). Each demo consultation costs real money (transcription + note
// drafting), so the demo deployment limits how many transcriptions run per
// cabinet and in total each day. Counted on tier1.voice_usage (one stt_batch
// row per transcribed consultation).

export type DemoCaps = { perCabinet: number; global: number };

export function demoCaps(env: Record<string, string | undefined> = process.env): DemoCaps {
  const n = (v: string | undefined, d: number) => {
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? Math.floor(x) : d;
  };
  return { perCabinet: n(env.DEMO_AI_DAILY_CAP, 15), global: n(env.DEMO_AI_GLOBAL_DAILY_CAP, 200) };
}

/** Pure decision, unit-tested. */
export function capDecision(
  used: { cabinet: number; global: number },
  caps: DemoCaps,
): { ok: true } | { ok: false; message: string } {
  if (used.cabinet >= caps.perCabinet) {
    return {
      ok: false,
      message: `În cabinetul demo se pot înregistra cel mult ${caps.perCabinet} consultații pe zi. Limita se resetează la noapte.`,
    };
  }
  if (used.global >= caps.global) {
    return {
      ok: false,
      message: "Limita zilnică de consultații demo a fost atinsă. Încercați din nou mâine.",
    };
  }
  return { ok: true };
}

/** In the demo deployment, may this cabinet start another AI consultation? */
export async function demoScribeAllowed(
  practiceId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isDemo()) return { ok: true };
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  const [cabinet] = await db1
    .select({ n: sql<number>`count(*)::int` })
    .from(voiceUsage)
    .where(and(eq(voiceUsage.practiceId, practiceId), eq(voiceUsage.kind, "stt_batch"), gte(voiceUsage.createdAt, since)));
  const [global] = await db1
    .select({ n: sql<number>`count(*)::int` })
    .from(voiceUsage)
    .where(and(eq(voiceUsage.kind, "stt_batch"), gte(voiceUsage.createdAt, since)));
  return capDecision({ cabinet: cabinet?.n ?? 0, global: global?.n ?? 0 }, demoCaps());
}
