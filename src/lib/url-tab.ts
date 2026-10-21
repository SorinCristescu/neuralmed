import * as React from "react";
import { useSearchParams } from "next/navigation";

// Tabs that follow the URL (docs/plans/asistent-ghid-si-navigare.md, B), so
// a link can open a page on a given tab: the assistant's navigation, the "?"
// help links, notifications and e-mails. The URL is the state: a tab change
// replaces the entry (no history spam), and a value the viewer does not have
// falls back to the default. The native History API keeps useSearchParams in
// step without a server round trip.

export function tabFrom<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** `search` with `param` set to `value`, or without it when `value` is the default. */
export function searchWithParam(search: string, param: string, value: string, fallback: string): string {
  const params = new URLSearchParams(search);
  if (value === fallback) params.delete(param);
  else params.set(param, value);
  const next = params.toString();
  return next ? `?${next}` : "";
}

export function useUrlTab<T extends string>(
  allowed: readonly T[],
  fallback: T,
  param = "tab",
): [T, (tab: string) => void] {
  const searchParams = useSearchParams();
  const tab = tabFrom(searchParams.get(param), allowed, fallback);
  const setTab = React.useCallback(
    (next: string) => {
      const search = searchWithParam(window.location.search, param, next, fallback);
      window.history.replaceState(null, "", `${window.location.pathname}${search}`);
    },
    [param, fallback],
  );
  return [tab, setTab];
}
