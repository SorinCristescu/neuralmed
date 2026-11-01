"use client";

import * as React from "react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { PATIENT_TABS, tabKeys } from "@/lib/nav/tabs";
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

// Order and labels: PATIENT_TABS. Documente (W7) lists the documents the
// practice ISSUED to this patient; physician-scoped like the clinical tabs,
// so a null panel drops it for everyone else.
const TABS = tabKeys(PATIENT_TABS).map((value) => ({ value, label: PATIENT_TABS[value] }));

// What each tab holds: its contextual hint (components/ui/hint.tsx).
const TAB_HINTS: Record<keyof typeof PATIENT_TABS, string> = {
  fisa: "Identitate, asigurare, antecedente, medicație și diagnosticele pe consultații",
  analize: "Rezultatele de laborator și buletinele încărcate",
  tratamente: "Tratamentele prescrise la consultații",
  vizite: "Consultațiile încheiate; le deschideți pe cele ținute de dumneavoastră",
  documente: "Documentele emise pacientului și notele pentru el",
  identitate: "Datele de identitate, de contact și asigurarea",
  programari: "Programările pacientului, trecute și viitoare",
  consimtaminte: "Formularele trimise pacientului și consimțămintele lui",
};

export function PatientTabs({
  patientName,
  visitLabel,
  action,
  consents,
  identity = null,
  record,
  labs,
  treatments,
  visits,
  appointments = null,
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
  // Datele de identitate and Programări: the tabs of a viewer without a
  // clinical role (spec #1, D19).
  identity?: React.ReactNode | null;
  record: React.ReactNode | null;
  labs: React.ReactNode | null;
  treatments: React.ReactNode | null;
  // Null for a member without a clinical role (spec #1, D19).
  visits: React.ReactNode | null;
  appointments?: React.ReactNode | null;
  documents?: React.ReactNode | null;
}) {
  const panels: Record<string, React.ReactNode | null> = {
    consimtaminte: consents,
    identitate: identity,
    programari: appointments,
    fisa: record,
    analize: labs,
    tratamente: treatments,
    vizite: visits,
    documente: documents,
  };
  const available = TABS.filter((t) => panels[t.value] !== null);

  // Open on the first tab this viewer actually has — an assistant, who sees
  // neither Fișa medicală nor Analize nor Tratamente, lands on Istoric vizite;
  // Recepția, on Date de identitate.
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
            <NMTabsTrigger
              key={t.value}
              value={t.value}
              data-doc={`tab-${t.value}`}
              hint={TAB_HINTS[t.value]}
            >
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
