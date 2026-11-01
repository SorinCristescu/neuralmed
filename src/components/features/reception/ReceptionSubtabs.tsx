"use client";

import * as React from "react";

import { DemoCallCard } from "@/components/features/demo/DemoCallCard";
import { KioskDevicesCard } from "@/components/features/kiosk/KioskDevicesCard";
import { FormDispatchCard } from "@/components/features/reception/FormDispatchCard";
import { LateArrivalCard } from "@/components/features/reception/LateArrivalCard";
import {
  ReceptionLineForm,
  ReceptionLoadError,
  ReceptionStatus,
  ReceptionVoiceForm,
  useReceptionData,
} from "@/components/features/reception/ReceptionPanel";
import { SelfServiceWindowCard } from "@/components/features/reception/SelfServiceWindowCard";
import { TriageKeywordsCard } from "@/components/features/reception/TriageKeywordsCard";
import { VisitTypesPointerCard } from "@/components/features/reception/VisitTypesPointerCard";
import { NMTabs, NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";
import type { FormDispatchSettings } from "@/features/onboarding/dispatch-settings";
import type { getTriageSettings } from "@/features/reception/server/actions";
import { RECEPTION_TABS } from "@/lib/nav/tabs";
import { useUrlTab } from "@/lib/url-tab";

// Organizație › Recepție on subtabs (7.8). One subject per subtab, each form
// with its own Salvează (the cards that save as you go keep doing so). The
// subtab follows `?sectiune=`, so the assistant, help links and e-mails can
// open one directly. The phone data loads once for the whole tab.

type Triage = NonNullable<Awaited<ReturnType<typeof getTriageSettings>>>;
type Section = keyof typeof RECEPTION_TABS;

const ADMIN_ONLY: readonly Section[] = ["cuvinte-cheie", "formulare"];

/**
 * The subtabs a member gets. `isAdmin` is null while the page still loads
 * who the member is: then every subtab shows, so a link to an admin subtab
 * opens it instead of falling back to Stare. The keyword list and form
 * dispatch are the administrator's only.
 */
export function receptionSections(isAdmin: boolean | null): Section[] {
  return (Object.keys(RECEPTION_TABS) as Section[]).filter((s) => isAdmin !== false || !ADMIN_ONLY.includes(s));
}

export function ReceptionSubtabs({
  isAdmin,
  triage,
  dispatch,
}: {
  /** null while unknown. */
  isAdmin: boolean | null;
  /** null while loading, or for a member who is not an administrator. */
  triage: Triage | null;
  dispatch: FormDispatchSettings | null;
}) {
  const sections = receptionSections(isAdmin);
  // What each section holds: its contextual hint (right of the vertical list).
  const SECTION_HINTS: Record<keyof typeof RECEPTION_TABS, string> = {
    stare: "Dacă Recepția AI răspunde acum la telefon",
    numar: "Numărul de telefon la care răspunde Recepția AI",
    voce: "Vocea cu care vorbește Recepția AI",
    "cuvinte-cheie": "Cuvintele de urgență care trimit pacientul la 112 și anunță echipa",
    formulare: "Cum primesc pacienții formularele înainte de consultație",
    mutari: "Până când își pot muta pacienții singuri programarea și ce se întâmplă la întârzieri",
    tablete: "Tabletele din sala de așteptare, pe care pacienții completează formularele",
  };
  const [section, setSection] = useUrlTab(sections, "stare", "sectiune");
  const reception = useReceptionData();

  return (
    <NMTabs
      value={section}
      onValueChange={setSection}
      orientation="vertical"
      className="min-h-0 flex-1 gap-6 lg:flex-row lg:gap-10"
    >
      <NMTabsList
        aria-label="Secțiunile recepției"
        // lg:self-start: the strip (and its grey line) is as tall as its tabs,
        // and stays put while the right pane scrolls.
        className="shrink-0 gap-0 overflow-x-auto lg:w-52 lg:flex-col lg:items-stretch lg:self-start lg:overflow-visible lg:border-b-0 lg:border-l"
      >
        {sections.map((s) => (
          <NMTabsTrigger
            key={s}
            value={s}
            data-doc={`receptie-${s}`}
            className="shrink-0 px-3 text-left whitespace-nowrap lg:-mb-0 lg:-ml-px lg:border-b-0 lg:border-l-2 lg:py-2.5 lg:data-[state=active]:border-primary"
            hint={SECTION_HINTS[s]}
            hintSide="right"
          >
            {RECEPTION_TABS[s]}
          </NMTabsTrigger>
        ))}
      </NMTabsList>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto pr-1">
        <NMTabsContent value="stare" className="grid max-w-2xl content-start gap-6">
          {/* Demo only — renders nothing in the real app. */}
          <DemoCallCard />
          <PhonePart reception={reception}>{(settings) => <ReceptionStatus settings={settings} />}</PhonePart>
        </NMTabsContent>

        <NMTabsContent value="numar" className="max-w-2xl">
          <PhonePart reception={reception}>
            {(settings) => <ReceptionLineForm settings={settings} onSaved={reception.setSettings} />}
          </PhonePart>
        </NMTabsContent>

        <NMTabsContent value="voce" className="max-w-2xl">
          <PhonePart reception={reception}>
            {(settings) =>
              reception.voices === null ? null : (
                <ReceptionVoiceForm settings={settings} voices={reception.voices} onSaved={reception.setSettings} />
              )
            }
          </PhonePart>
        </NMTabsContent>

        <NMTabsContent value="cuvinte-cheie" className="max-w-2xl">
          {triage && <TriageKeywordsCard seeded={triage.seeded} extraKeywords={triage.extraKeywords} />}
        </NMTabsContent>

        <NMTabsContent value="formulare" className="max-w-2xl">
          {dispatch && <FormDispatchCard initial={dispatch} />}
        </NMTabsContent>

        <NMTabsContent value="mutari" className="grid max-w-2xl content-start gap-6">
          {/* How close to the appointment patients may still change it
              themselves — on the phone, in the portal and from the e-mail. */}
          <SelfServiceWindowCard />
          {/* Patients who call to say they are late. */}
          <LateArrivalCard />
          {/* Online booking lives on each visit type (7.7). */}
          <VisitTypesPointerCard />
        </NMTabsContent>

        <NMTabsContent value="tablete" className="max-w-2xl">
          <KioskDevicesCard canManage={isAdmin === true} />
        </NMTabsContent>
      </div>
    </NMTabs>
  );
}

// Stare, Număr and Voce share one load of the phone settings.
function PhonePart({
  reception,
  children,
}: {
  reception: ReturnType<typeof useReceptionData>;
  children: (settings: NonNullable<ReturnType<typeof useReceptionData>["settings"]>) => React.ReactNode;
}) {
  if (reception.failed) return <ReceptionLoadError />;
  if (!reception.settings) return null;
  return <>{children(reception.settings)}</>;
}
