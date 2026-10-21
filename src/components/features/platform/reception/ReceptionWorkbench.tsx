"use client";

import { NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";
import { TrailTabs } from "@/components/features/nav/TrailTabs";

import { ReceptionLab } from "./ReceptionLab";

// The tabs of Configurare recepție. Each tab lands with its feature — no
// empty tabs ahead of time (same rule as the platform nav).
const TABS = { test: "Test" } as const;

export function ReceptionWorkbench() {
  return (
    <TrailTabs defaultValue="test" labels={TABS} className="flex min-h-0 flex-1 flex-col">
      <NMTabsList>
        {Object.entries(TABS).map(([value, label]) => (
          <NMTabsTrigger key={value} value={value}>
            {label}
          </NMTabsTrigger>
        ))}
      </NMTabsList>
      <NMTabsContent value="test" className="flex min-h-0 flex-1 flex-col pt-4">
        <ReceptionLab />
      </NMTabsContent>
    </TrailTabs>
  );
}
