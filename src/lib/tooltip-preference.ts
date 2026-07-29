"use client";

import * as React from "react";

// Whether tooltips are shown anywhere in the app. Kept in a cookie and exposed
// as an external store — the same shape as the language preference — so the
// toggle and every tooltip read it without a provider, an effect, or a round
// trip to the server.
//
// It lives in `lib` rather than beside the toggle because the consumer is
// `components/ui/tooltip`, a primitive: a UI primitive importing from a
// feature component would invert the dependency direction.

const COOKIE = "nm-tooltips";
const listeners = new Set<() => void>();

function read(): boolean {
  // Absent cookie = on. Tooltips are the default experience; you opt out.
  return (
    document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${COOKIE}=`))
      ?.split("=")[1] !== "off"
  );
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTooltipsEnabled(): boolean {
  // Server snapshot is `true` — the default — and costs nothing to get wrong:
  // Radix renders tooltip content only once it opens, which never happens
  // during SSR, so there is no markup to mismatch on hydration.
  return React.useSyncExternalStore(subscribe, read, () => true);
}

export function setTooltipsEnabled(enabled: boolean): void {
  document.cookie = `${COOKIE}=${enabled ? "on" : "off"}; path=/; max-age=31536000; samesite=lax`;
  // Notify every mounted tooltip and the toggle itself in the same tick.
  listeners.forEach((cb) => cb());
}
