import type { AssistantCard } from "@/features/assistant/server/agent";

// The navigation an assistant answer asks for, read off its cards. The
// server built the href from the screen registry; the client still opens
// only an in-app path (defence in depth: never another origin, never a
// scheme). When one answer opened several screens, the last one wins.

export type Navigation = { href: string; label: string };
export type NavigateCardData = Navigation & { kind: "navigate"; from?: string };

export const isInAppPath = (href: unknown): href is string =>
  typeof href === "string" && href.startsWith("/") && !href.startsWith("//") && !href.includes("\\");

export function isNavigateCard(card: AssistantCard): card is AssistantCard & { data: NavigateCardData } {
  const d = card.data as Partial<NavigateCardData> | null;
  return card.tool === "openScreen" && d?.kind === "navigate" && isInAppPath(d.href) && typeof d.label === "string";
}

export function lastNavigation(cards: AssistantCard[]): Navigation | null {
  const nav = cards.filter(isNavigateCard).at(-1);
  return nav ? { href: nav.data.href, label: nav.data.label } : null;
}

/** The cards with `from` (where the doctor was) on each navigation, for "Înapoi". */
export function withOrigin(cards: AssistantCard[], from: string): AssistantCard[] {
  return cards.map((c) => (isNavigateCard(c) ? { ...c, data: { ...c.data, from } } : c));
}
