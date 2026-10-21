"use client";

import * as React from "react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { NMTabs } from "@/components/nm/tabs";

// NMTabs that put the open tab in the top-bar breadcrumb ("Baze de date ›
// Voci"). For server pages: the tab contents stay server-rendered children;
// only the selected value lives here.
export function TrailTabs({
  defaultValue,
  labels,
  className,
  children,
}: {
  defaultValue: string;
  labels: Record<string, string>;
  className?: string;
  children: React.ReactNode;
}) {
  const [value, setValue] = React.useState(defaultValue);
  useReportBreadcrumbTrail(labels[value]);
  return (
    <NMTabs value={value} onValueChange={setValue} className={className}>
      {children}
    </NMTabs>
  );
}
