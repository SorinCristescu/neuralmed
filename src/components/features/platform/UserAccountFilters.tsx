"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { FilterSearch, FilterSelect } from "@/components/features/platform/TableFilters";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUSES } from "@/features/accounts/statuses";

type Sort = "recent" | "name";
const SORT_LABEL: Record<Sort, string> = { recent: "Cele mai noi", name: "Nume (A–Z)" };

// Platform → Pacienți filters. The list is filtered on the server, so the
// URL is the state: a dropdown applies at once, the search after a short
// pause in typing.
export function UserAccountFilters({ q, status, sort }: { q: string; status: string; sort: Sort }) {
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = React.useState(q);

  const apply = React.useCallback(
    (next: { q?: string; status?: string; sort?: Sort }) => {
      const params = new URLSearchParams();
      const v = { q: query, status, sort, ...next };
      if (v.q.trim()) params.set("q", v.q.trim());
      if (v.status !== "all") params.set("status", v.status);
      if (v.sort !== "recent") params.set("sort", v.sort);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [query, status, sort, pathname, router],
  );

  React.useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => apply({ q: query }), 300);
    return () => clearTimeout(timer);
  }, [query, q, apply]);

  return (
    <div className="grid shrink-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))]">
      <FilterSearch
        id="patients-search"
        placeholder="Nume, email sau telefon…"
        value={query}
        onChange={setQuery}
        className="sm:col-span-2 lg:col-span-1"
      />
      <FilterSelect
        id="patients-status"
        label="Status"
        options={["all", ...ACCOUNT_STATUSES] as const}
        labels={{ all: "Toate", ...ACCOUNT_STATUS_LABEL }}
        value={(status || "all") as "all" | (typeof ACCOUNT_STATUSES)[number]}
        onChange={(v) => apply({ status: v })}
      />
      <FilterSelect
        id="patients-sort"
        label="Sortare"
        options={["recent", "name"] as const}
        labels={SORT_LABEL}
        value={sort}
        onChange={(v) => apply({ sort: v })}
      />
    </div>
  );
}
