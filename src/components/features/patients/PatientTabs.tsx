"use client";

import * as React from "react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { useUrlTab } from "@/lib/url-tab";
import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";

// Tab shell for the patient record. The panels themselves are rendered on the
// SERVER and handed in as props — only the active-tab state needs to be
// client-side, so none of the clinical data crosses into a client bundle it
// would not otherwise reach.
//
// A null panel DROPS its tab rather than showing it empty: Fișa medicală,
// Analize and Tratamente all read data RLS scopes to the treating physician,
// and a visible-but-empty tab would tell an assistant "nothing on file" when
// the truth is "not yours to see".

// Clinical first, paperwork last: Consimțăminte is administrative and sits at
// the end, so opening a record lands on what a clinician actually came for.
const TABS = [
  { value: "fisa", label: "Fișa medicală" },
  { value: "analize", label: "Analize" },
  { value: "tratamente", label: "Tratamente" },
  { value: "vizite", label: "Istoric vizite" },
  // W7 — documents the practice ISSUED to this patient. Physician-scoped like
  // the clinical tabs, so a null panel drops it for everyone else.
  { value: "documente", label: "Documente" },
  { value: "consimtaminte", label: "Consimțăminte" },
] as const;

export function PatientTabs({
  patientName,
  visitLabel,
  action,
  consents,
  record,
  labs,
  treatments,
  visits,
  documents = null,
}: {
  patientName: string;
  // Set (as "28 iulie 2026, 08:02") when a consultation is open inside the
  // history tab — it becomes the last crumb and pins the tab open.
  visitLabel?: string | null;
  // Sits at the right end of the tab row (the Start Visit button); null for
  // viewers who cannot start a consultation.
  action?: React.ReactNode | null;
  consents: React.ReactNode;
  record: React.ReactNode | null;
  labs: React.ReactNode | null;
  treatments: React.ReactNode | null;
  visits: React.ReactNode;
  documents?: React.ReactNode | null;
}) {
  const panels: Record<string, React.ReactNode | null> = {
    consimtaminte: consents,
    fisa: record,
    analize: labs,
    tratamente: treatments,
    vizite: visits,
    documente: documents,
  };
  const available = TABS.filter((t) => panels[t.value] !== null);

  // Open on the first tab this viewer actually has — an assistant, who sees
  // neither Fișa medicală nor Analize nor Tratamente, lands on Istoric vizite.
  // ?tab=… opens another one (the assistant's navigation, help links); a tab
  // this viewer does not have falls back to that first one.
  const [tab, setTab] = useUrlTab(
    available.map((t) => t.value),
    available[0]?.value ?? "consimtaminte",
  );

  // An open consultation IS the history tab — switching away from it while it
  // is showing would strand the ?visit= URL on a tab that no longer displays
  // it, so the tab follows the URL rather than local state.
  const activeTab = visitLabel ? "vizite" : tab;

  // "Pacienți › Adrian Marin › Istoric vizite › 28 iulie 2026, 08:02"
  const activeLabel = TABS.find((t) => t.value === activeTab)?.label;
  useReportBreadcrumbTrail(patientName, activeLabel, visitLabel);

  return (
    <NMTabs value={activeTab} onValueChange={setTab} className="gap-6">
      {/* The underline stays on the list itself, so it ends at the last tab
          rather than running the width of the page behind the action. */}
      <div className="flex items-center justify-between gap-4">
        <NMTabsList>
          {available.map((t) => (
            <NMTabsTrigger key={t.value} value={t.value}>
              {t.label}
            </NMTabsTrigger>
          ))}
        </NMTabsList>
        {action}
      </div>

      {available.map((t) => (
        <NMTabsContent key={t.value} value={t.value}>
          {panels[t.value]}
        </NMTabsContent>
      ))}
    </NMTabs>
  );
}
