"use client";

import * as React from "react";

// Bridges a page's active-tab state into the global top-bar breadcrumb. The
// Topbar and the page are siblings under the practice layout, so they share
// this provider: the page reports its current tab label, the Topbar reads it
// and renders it as the trailing crumb.
type BreadcrumbTabContextValue = {
  tab: string | null;
  setTab: (tab: string | null) => void;
};

const BreadcrumbTabContext =
  React.createContext<BreadcrumbTabContextValue | null>(null);

export function BreadcrumbTabProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [tab, setTab] = React.useState<string | null>(null);
  const value = React.useMemo(() => ({ tab, setTab }), [tab]);
  return (
    <BreadcrumbTabContext.Provider value={value}>
      {children}
    </BreadcrumbTabContext.Provider>
  );
}

// Read the reported tab label (Topbar side).
export function useBreadcrumbTab() {
  return React.useContext(BreadcrumbTabContext)?.tab ?? null;
}

// Report the current tab label to the breadcrumb (page side). Clears on
// unmount so pages without tabs show no trailing crumb.
export function useReportBreadcrumbTab(label: string | null) {
  const setTab = React.useContext(BreadcrumbTabContext)?.setTab;
  React.useEffect(() => {
    setTab?.(label);
    return () => setTab?.(null);
  }, [label, setTab]);
}
