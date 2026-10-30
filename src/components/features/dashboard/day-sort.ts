// Azi's lists sort by date from their header (#170). The order lives in the
// URL (`?programari=desc`, `?schite=desc`), so a reload, the back button and
// a shared link keep it, and the page stays a server component. Ascending is
// the default for both: the day in the order it happens, and the oldest
// draft first (the one that has waited longest).

export type SortDir = "asc" | "desc";
export type DayListKey = "programari" | "schite";

export function parseSortDir(value: string | string[] | undefined): SortDir {
  return value === "desc" ? "desc" : "asc";
}

export function sortByDate<T>(items: readonly T[], date: (item: T) => string, dir: SortDir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => sign * (Date.parse(date(a)) - Date.parse(date(b))));
}

// The link that flips one list and keeps the other list's order. Only the
// non-default order is written, so the plain /dashboard stays the default.
export function sortHref(
  current: Partial<Record<DayListKey, SortDir>>,
  key: DayListKey,
  dir: SortDir,
): string {
  const next = { ...current, [key]: dir === "asc" ? "desc" : "asc" };
  const params = new URLSearchParams();
  for (const k of ["programari", "schite"] as const) {
    if (next[k] === "desc") params.set(k, "desc");
  }
  return `?${params.toString()}`;
}
