import "server-only";

import { and, count, eq, gte } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { requireTier } from "@/lib/auth/requireTier";
import { db1 } from "@/lib/db/tier1/client";
import { assistantRequest } from "@/lib/db/tier1/schema";

// Who may ask the doctor's assistant, and how often (ticket #103, spec #67).
//
// 1. The plan: the assistant is in every plan (Starter and up — marketing
//    plans.ts), so the tier gate only stops it in read-only grace, when every
//    AI feature is off, as for Scrib AI (requireTier).
// 2. The pace: per Membru, at most `perMinute` questions in the last minute
//    (a stuck client or a script) and `perDay` in the last 24 hours (the AI
//    bill). Both are env-tunable without a deploy of code.
//
// Each admitted question leaves a row in tier1.assistant_request (0136).

export type AssistantLimits = { perMinute: number; perDay: number };

const envInt = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export function assistantLimits(): AssistantLimits {
  return {
    perMinute: envInt("ASSISTANT_LIMIT_PER_MINUTE", 12),
    perDay: envInt("ASSISTANT_LIMIT_PER_DAY", 300),
  };
}

export type Admission = { ok: true } | { ok: false; error: string; status: 403 | 429 };

export const READ_ONLY_RO =
  "Abonamentul este în perioada de grație, așa că funcțiile AI, inclusiv asistentul, sunt oprite. Actualizați metoda de plată pentru a le relua.";
export const UPGRADE_RO = "Asistentul nu este inclus în abonamentul cabinetului.";

/** The refusal for the counts so far, or null when one more question fits. */
export function paceRefusal(counts: { lastMinute: number; lastDay: number }, limits: AssistantLimits): string | null {
  if (counts.lastMinute >= limits.perMinute) {
    return `Ați pus ${limits.perMinute} întrebări în ultimul minut. Așteptați puțin și reîncercați.`;
  }
  if (counts.lastDay >= limits.perDay) {
    return `Ați ajuns la limita de ${limits.perDay} de întrebări în 24 de ore. Asistentul vă răspunde din nou mâine.`;
  }
  return null;
}

/** Admits one question from this Membru, or says why not. */
export async function admitAssistantRequest(
  ctx: PracticeContext,
  limits: AssistantLimits = assistantLimits(),
  now: Date = new Date(),
): Promise<Admission> {
  const gate = await requireTier(ctx.practiceId, "starter");
  if (!gate.ok) return { ok: false, status: 403, error: gate.reason === "read_only" ? READ_ONLY_RO : UPGRADE_RO };

  const since = (ms: number) => new Date(now.getTime() - ms);
  const countSince = async (from: Date) => {
    const [row] = await db1
      .select({ n: count() })
      .from(assistantRequest)
      .where(and(eq(assistantRequest.memberId, ctx.memberId), gte(assistantRequest.createdAt, from)));
    return row?.n ?? 0;
  };
  const [lastMinute, lastDay] = await Promise.all([countSince(since(60_000)), countSince(since(86_400_000))]);
  const refusal = paceRefusal({ lastMinute, lastDay }, limits);
  if (refusal) return { ok: false, status: 429, error: refusal };

  await db1.insert(assistantRequest).values({ practiceId: ctx.practiceId, memberId: ctx.memberId, createdAt: now });
  return { ok: true };
}
