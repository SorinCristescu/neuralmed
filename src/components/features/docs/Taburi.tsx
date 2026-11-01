"use client";

import * as React from "react";

import { NMTabs, NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";

// <Taburi> in MDX: the same thing explained for different cases (e.g. per
// role or per channel), on the app's own tabs.
export function Taburi({ items, children }: { items: string[]; children: React.ReactNode }) {
  return (
    <NMTabs defaultValue={items[0]} className="not-prose my-6">
      <NMTabsList>
        {items.map((item) => (
          <NMTabsTrigger key={item} value={item} hint={`Aceeași explicație, pentru: ${item}`}>
            {item}
          </NMTabsTrigger>
        ))}
      </NMTabsList>
      {children}
    </NMTabs>
  );
}

export function Tab({ value, children }: { value: string; children: React.ReactNode }) {
  return (
    <NMTabsContent value={value} className="nm-docs-prose pt-4 text-sm">
      {children}
    </NMTabsContent>
  );
}
