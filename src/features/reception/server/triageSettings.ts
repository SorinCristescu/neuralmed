import "server-only";

import { eq } from "drizzle-orm";

import {
  normalizeForTriage,
  triageSettingsFrom,
} from "@/features/reception/triage";
import { TRIAGE_KEYWORDS_RO } from "@/features/reception/triage-keywords-ro";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Per-practice triage keyword settings (TASK-083, FR-017 / PRD § UI/UX
// Settings). Additions are free; removals only apply to SEEDED defaults and
// arrive here after the UI's typed confirmation — this module still
// re-validates that every removal actually names a seeded keyword, so a
// forged request can't smuggle arbitrary strings into settings.

const MAX_EXTRA_KEYWORDS = 100;
const MAX_KEYWORD_LENGTH = 80;

export type TriageSettingsView = {
  seeded: { keyword: string; removed: boolean }[];
  extraKeywords: string[];
};

export async function getTriageSettingsForContext(
  ctx: PracticeContext,
): Promise<TriageSettingsView | null> {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { settings: true },
  });
  if (!practice) return null;
  const { extraKeywords, removedSeeded } = triageSettingsFrom(practice.settings);
  const removed = new Set(removedSeeded.map(normalizeForTriage));
  return {
    seeded: TRIAGE_KEYWORDS_RO.map((keyword) => ({
      keyword,
      removed: removed.has(normalizeForTriage(keyword)),
    })),
    extraKeywords,
  };
}

export type SaveTriageResult =
  | { ok: true }
  | { ok: false; error: { code: "VALIDATION" | "GONE"; message: string } };

export async function saveTriageSettingsForContext(
  ctx: PracticeContext,
  input: { extraKeywords: string[]; removedSeeded: string[] },
): Promise<SaveTriageResult> {
  const extraKeywords = [
    ...new Set(input.extraKeywords.map((k) => k.trim()).filter(Boolean)),
  ];
  if (extraKeywords.length > MAX_EXTRA_KEYWORDS) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: `Cel mult ${MAX_EXTRA_KEYWORDS} cuvinte-cheie proprii.`,
      },
    };
  }
  for (const keyword of extraKeywords) {
    if (keyword.length > MAX_KEYWORD_LENGTH) {
      return {
        ok: false,
        error: {
          code: "VALIDATION",
          message: `Cuvintele-cheie au cel mult ${MAX_KEYWORD_LENGTH} de caractere.`,
        },
      };
    }
    if (normalizeForTriage(keyword) === "  ") {
      return {
        ok: false,
        error: { code: "VALIDATION", message: "Cuvânt-cheie invalid." },
      };
    }
  }

  // Removals must name real seeded keywords (by normalized form).
  const seededNormalized = new Map(
    TRIAGE_KEYWORDS_RO.map((k) => [normalizeForTriage(k), k]),
  );
  const removedSeeded: string[] = [];
  for (const removal of new Set(input.removedSeeded)) {
    const canonical = seededNormalized.get(normalizeForTriage(removal));
    if (!canonical) {
      return {
        ok: false,
        error: {
          code: "VALIDATION",
          message: "Se pot dezactiva doar cuvinte-cheie din lista implicită.",
        },
      };
    }
    removedSeeded.push(canonical);
  }

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { settings: true },
  });
  if (!practice) {
    return { ok: false, error: { code: "GONE", message: "Cabinetul nu există." } };
  }
  const settings = {
    ...((practice.settings as Record<string, unknown>) ?? {}),
    triageKeywords: extraKeywords,
    triageKeywordRemovals: removedSeeded,
  };
  await db1
    .update(practices)
    .set({ settings })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true };
}
