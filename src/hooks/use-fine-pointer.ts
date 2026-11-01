import * as React from "react"

// True when the main input can hover precisely: a mouse or a trackpad. Phones
// and tablets answer false, and there the app shows no hover hints at all.
// A tap would open and close them in the same gesture, and the portal's
// "native app" feel on touch screens has no place for them.
const QUERY = "(hover: hover) and (pointer: fine)"

// jsdom (unit tests) and very old browsers have no matchMedia. Treat them as
// a desktop rather than crash every component that renders a tooltip.
function query(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null
}

function subscribe(callback: () => void) {
  const mql = query()
  mql?.addEventListener("change", callback)
  return () => mql?.removeEventListener("change", callback)
}

export function useFinePointer() {
  return React.useSyncExternalStore(
    subscribe,
    () => query()?.matches ?? true,
    // Desktop-first, like useIsMobile. Tooltip content is only rendered once
    // it opens, which never happens on the server, so there is nothing to
    // mismatch on hydration.
    () => true,
  )
}
