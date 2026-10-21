"use client";

import * as React from "react";

// Bridges a page's own navigation state into the global top-bar breadcrumb.
// The Topbar and the page are siblings under the practice layout, so they
// share this provider: the page reports the crumbs that follow its section
// label, and the Topbar renders them.
//
// A TRAIL rather than a single label, because a record page contributes two
// crumbs — which record, then which tab of it ("Pacienți › Adrian Marin ›
// Consimțăminte"). Pages with only tabs report a trail of one.
type BreadcrumbTrailContextValue = {
  trail: string[];
  setTrail: (trail: string[]) => void;
};

const BreadcrumbTrailContext =
  React.createContext<BreadcrumbTrailContextValue | null>(null);

export function BreadcrumbTabProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [trail, setTrail] = React.useState<string[]>([]);
  const value = React.useMemo(() => ({ trail, setTrail }), [trail]);
  return (
    <BreadcrumbTrailContext.Provider value={value}>
      {children}
    </BreadcrumbTrailContext.Provider>
  );
}

// Read the reported trail (Topbar side).
export function useBreadcrumbTrail() {
  return React.useContext(BreadcrumbTrailContext)?.trail ?? [];
}

// Unit Separator: cannot occur in a label, so join/split round-trips even
// for a name containing punctuation.
const SEP = "\u001f";

// Report the crumbs after the section label (page side). Empty/nullish labels
// are dropped, so a not-yet-loaded record name simply contributes nothing.
// Clears on unmount, so a page without its own crumbs shows none.
//
// The effect keys off the JOINED labels, not the rest array: the array is a
// fresh identity every render and would otherwise re-fire forever.
export function useReportBreadcrumbTrail(
  ...labels: (string | null | undefined)[]
) {
  const setTrail = React.useContext(BreadcrumbTrailContext)?.setTrail;
  const key = labels.filter(Boolean).join(SEP);
  React.useEffect(() => {
    setTrail?.(key ? key.split(SEP) : []);
    return () => setTrail?.([]);
  }, [key, setTrail]);
}

// Server pages cannot call the hook: they render this instead, e.g. a record
// page reporting the record's name.
export function ReportBreadcrumbTrail({
  labels,
}: {
  labels: (string | null | undefined)[];
}) {
  useReportBreadcrumbTrail(...labels);
  return null;
}
