// Organizație › Prețuri (7.7): the cabinet's visit types are its one price
// list. Pure, so the rules are unit-tested.

/** Upper bound of a visit type's price, in lei (the action's Zod cap). */
export const MAX_PRICE_LEI = 100_000;

/** "250", "250,50", "99.9" → cents. Null for anything that is not an amount. */
export function parseLeiToCents(input: string): number | null {
  const text = input.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const lei = Number(text);
  if (!Number.isFinite(lei) || lei > MAX_PRICE_LEI) return null;
  return Math.round(lei * 100);
}

export const NO_PRICES_INSTRUCTION =
  "Prețurile nu se comunică prin asistent. La întrebări despre prețuri, spuneți că un coleg de la recepție le poate comunica și oferiți handoff.";

export type ReceptionPrice = { label: string; amountRON: number };

/**
 * What the Recepția AI may say about money: the active visit types that have
 * a price, only when the cabinet turned «Recepția AI poate comunica
 * prețurile» on. Otherwise an explicit instruction, so the agent offers a
 * human instead of improvising a number.
 */
export function receptionPrices(
  types: { name: string; priceCents: number; active: boolean }[],
  disclose: boolean,
): ReceptionPrice[] | string {
  const priced = types
    .filter((t) => t.active && t.priceCents > 0)
    .map((t) => ({ label: t.name, amountRON: t.priceCents / 100 }));
  return disclose && priced.length > 0 ? priced : NO_PRICES_INSTRUCTION;
}

/** 30000 → "300 lei", 15050 → "150,50 lei". */
export function formatLei(cents: number): string {
  const whole = cents % 100 === 0;
  return `${(cents / 100).toFixed(whole ? 0 : 2).replace(".", ",")} lei`;
}
