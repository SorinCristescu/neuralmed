import type { AssistantCard } from "@/features/assistant/server/agent";
import type { Tour } from "@/features/assistant/navigation/spotlight";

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

/** The guided tour an answer asks for (showHelpTour), steps with in-app screens only. */
export function lastTour(cards: AssistantCard[]): Tour | null {
  for (const card of [...cards].reverse()) {
    const d = card.data as { kind?: string; title?: unknown; steps?: unknown; docsHref?: unknown } | null;
    if (card.tool !== "showHelpTour" || d?.kind !== "tour" || !Array.isArray(d.steps)) continue;
    const steps = d.steps.filter(
      (s): s is Tour["steps"][number] =>
        (s?.target === undefined || typeof s.target === "string") &&
        typeof s?.text === "string" &&
        (s.href === undefined || isInAppPath(s.href)),
    );
    if (steps.length === 0) continue;
    const doc = (d as { doc?: { slug?: unknown; index?: unknown } }).doc;
    return {
      title: typeof d.title === "string" ? d.title : "Ghid",
      steps,
      docsHref: isInAppPath(d.docsHref) ? d.docsHref : undefined,
      ...(typeof doc?.slug === "string" && Number.isInteger(doc.index)
        ? { doc: { slug: doc.slug, index: doc.index as number } }
        : {}),
    };
  }
  return null;
}

/** The cards with `from` (where the doctor was) on each navigation, for "Înapoi". */
export function withOrigin(cards: AssistantCard[], from: string): AssistantCard[] {
  return cards.map((c) => (isNavigateCard(c) ? { ...c, data: { ...c.data, from } } : c));
}
