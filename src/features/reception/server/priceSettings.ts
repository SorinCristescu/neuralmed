import "server-only";

import { eq } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Per-practice price disclosure for the reception assistant (spec §7).
// Two facts in practices.settings: `priceList` (what the prices are) and
// `voicePriceDisclosure` (whether the assistant may SPEAK them). Default is
// off — with disclosure off the agent is told to offer a human for price
// questions instead of improvising (agent.ts getCabinetInfo).

const MAX_PRICES = 100;
const MAX_LABEL = 120;

export type PriceEntry = { label: string; amountRON: number };
export type PriceSettingsView = {
  priceList: PriceEntry[];
  voicePriceDisclosure: boolean;
};

export function priceSettingsFrom(settings: unknown): PriceSettingsView {
  const s = (settings ?? {}) as {
    priceList?: unknown;
    voicePriceDisclosure?: unknown;
  };
  const priceList = Array.isArray(s.priceList)
    ? s.priceList
        .filter(
          (p): p is PriceEntry =>
            typeof p === "object" &&
            p !== null &&
            typeof (p as PriceEntry).label === "string" &&
            typeof (p as PriceEntry).amountRON === "number" &&
            Number.isFinite((p as PriceEntry).amountRON),
        )
        .slice(0, MAX_PRICES)
        .map((p) => ({ label: p.label, amountRON: p.amountRON }))
    : [];
  return { priceList, voicePriceDisclosure: s.voicePriceDisclosure === true };
}

export async function getPriceSettingsForContext(
  ctx: PracticeContext,
): Promise<PriceSettingsView | null> {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { settings: true },
  });
  if (!practice) return null;
  return priceSettingsFrom(practice.settings);
}

export type SavePriceResult =
  | { ok: true }
  | { ok: false; error: { code: "VALIDATION" | "GONE"; message: string } };

export async function savePriceSettingsForContext(
  ctx: PracticeContext,
  input: PriceSettingsView,
): Promise<SavePriceResult> {
  const priceList: PriceEntry[] = [];
  for (const entry of input.priceList.slice(0, MAX_PRICES)) {
    const label = entry.label.trim();
    if (!label || label.length > MAX_LABEL) {
      return {
        ok: false,
        error: { code: "VALIDATION", message: "Denumire de preț invalidă." },
      };
    }
    const amount = Math.round(entry.amountRON);
    if (!Number.isFinite(amount) || amount < 0 || amount > 100_000) {
      return {
        ok: false,
        error: { code: "VALIDATION", message: "Sumă invalidă." },
      };
    }
    priceList.push({ label, amountRON: amount });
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
    priceList,
    voicePriceDisclosure: input.voicePriceDisclosure && priceList.length > 0,
  };
  await db1
    .update(practices)
    .set({ settings })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true };
}
