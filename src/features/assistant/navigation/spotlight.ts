// The guided tour's mechanics (docs/plans/asistent-ghid-si-navigare.md, C),
// kept out of the component so they can be tested: finding a step's target
// on the live page, and placing the popover beside it.

export type TourStep = {
  /** The data-doc anchor the step points at; none: a step said in words only. */
  target?: string;
  /** What to do, shown (and spoken) for the step. */
  text: string;
  /** In-app path to open first, when the step lives on another screen. */
  href?: string;
};

export type Tour = {
  title: string;
  steps: TourStep[];
  docsHref?: string;
  /** The docs tour it came from: the narration reads its steps by this. */
  doc?: { slug: string; index: number };
};

/**
 * The first element not hidden with data-doc=`target`, waiting up to
 * `timeoutMs` for it to appear (a screen still loading, a dialog opening).
 * Null when it never shows up: the step then falls back to text.
 */
export function waitForTarget(target: string, timeoutMs = 5000, root: ParentNode = document): Promise<Element | null> {
  // Compared as an attribute value, never spliced into a selector: the
  // target is data from the docs.
  const find = () =>
    [...root.querySelectorAll("[data-doc]")].find(
      (el) => el.getAttribute("data-doc") === target && !el.closest("[hidden], [inert]"),
    ) ?? null;
  const now = find();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const el = find();
      if (el) {
        clearTimeout(timer);
        observer.disconnect();
        resolve(el);
      }
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      resolve(null);
    }, timeoutMs);
    observer.observe(root instanceof Document ? root.body : (root as Node), {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-doc", "class", "style", "hidden"],
    });
  });
}

export type Rect = { top: number; left: number; width: number; height: number };

/**
 * Where the popover goes: under the target when it fits, else above, else
 * centred on the screen; always inside the viewport with a margin.
 */
export function popoverPosition(
  target: Rect | null,
  popover: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 12,
  margin = 16,
): { top: number; left: number } {
  const clampLeft = (x: number) => Math.min(Math.max(x, margin), viewport.width - popover.width - margin);
  if (!target) {
    return { top: (viewport.height - popover.height) / 2, left: clampLeft((viewport.width - popover.width) / 2) };
  }
  const left = clampLeft(target.left);
  const below = target.top + target.height + gap;
  if (below + popover.height <= viewport.height - margin) return { top: below, left };
  const above = target.top - gap - popover.height;
  if (above >= margin) return { top: above, left };
  return { top: Math.max(margin, viewport.height - popover.height - margin), left };
}
