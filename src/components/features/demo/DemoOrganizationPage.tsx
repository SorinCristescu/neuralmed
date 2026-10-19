"use client";

import * as React from "react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { CnasSigningSettings } from "@/components/features/settings/CnasSigningSettings";
import { DemoPanel } from "@/components/features/demo/DemoPanel";
import { NMTabs, NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";
import { DEMO_PERSONAS } from "@/lib/demo/personas";

// Organizație in the demo deployment (docs/plans/cabinet-demo.md §Step 4).
// The real page edits the REAL Clerk organization (name, logo, invitations),
// which the demo must never touch, and assumes an organization exists, which
// staff and prospect demos don't have. So the demo shows its own page: the
// Demo controls, the demo team, and CNAS.

const LABELS: Record<string, string> = {
  demo: "Demo",
  membri: "Membri",
  cnas: "CNAS și semnătură",
};

export function DemoOrganizationPage() {
  const [tab, setTab] = React.useState("demo");
  useReportBreadcrumbTrail(LABELS[tab]);

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <NMTabs value={tab} onValueChange={setTab} className="flex flex-1 flex-col">
        <div className="sticky top-0 z-10 bg-background px-8 pt-6">
          <NMTabsList>
            <NMTabsTrigger value="demo">Demo</NMTabsTrigger>
            <NMTabsTrigger value="membri">Membri</NMTabsTrigger>
            <NMTabsTrigger value="cnas">CNAS și semnătură</NMTabsTrigger>
          </NMTabsList>
        </div>
        <NMTabsContent value="demo" className="p-8 pt-6">
          <DemoPanel />
        </NMTabsContent>
        <NMTabsContent value="membri" className="p-8 pt-6">
          <section className="grid max-w-3xl gap-4">
            <p className="text-sm text-muted-foreground">
              Echipa cabinetului demo. Este fictivă: în demo nu se trimit invitații și nu se modifică echipa
              reală. Schimbați rolul din tabul Demo sau din banda „Mod demo”.
            </p>
            <ul className="grid gap-px border border-border-muted bg-border-muted">
              {DEMO_PERSONAS.map((p) => (
                <li key={p.key} className="grid gap-0.5 bg-card p-4">
                  <span className="text-sm font-medium">{p.displayName}</span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    {p.label}
                    {p.parafa ? ` · parafa ${p.parafa}` : ""}
                  </span>
                  <span className="text-sm text-muted-foreground">{p.summary}</span>
                </li>
              ))}
            </ul>
          </section>
        </NMTabsContent>
        <NMTabsContent value="cnas" className="p-8 pt-6">
          <CnasSigningSettings />
        </NMTabsContent>
      </NMTabs>
    </main>
  );
}
