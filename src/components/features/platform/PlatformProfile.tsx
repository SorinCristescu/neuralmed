"use client";

import * as React from "react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import {
  PushDeviceToggle,
  type PushEnrolment,
} from "@/components/features/notifications/PushDeviceToggle";
import {
  PersonalDetailsSection,
  PreferencesSection,
  SignOutButton,
} from "@/components/features/user/ProfileSections";
import { NMLabel } from "@/components/nm/input";
import { NMTabs, NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";
import {
  getStaffPushStatus,
  subscribeStaffPush,
  unsubscribeStaffPush,
} from "@/features/platform/server/staffPushActions";

const TAB_LABELS: Record<string, string> = {
  "date-personale": "Date personale",
  preferinte: "Preferințe",
  notificari: "Notificări",
};

// Staff devices are recorded apart from cabinet members'. Turning platform
// notifications off keeps the browser's subscription: the cabinet may use it.
const PLATFORM_PUSH: PushEnrolment = {
  isEnrolled: async (endpoint) => (await getStaffPushStatus({ endpoint })).enrolled,
  enrol: subscribeStaffPush,
  withdraw: (endpoint) => unsubscribeStaffPush({ endpoint }),
  releaseBrowser: false,
};

// Platformă → Profil: personal details with the platform role, preferences,
// and the staff notifications for this device.
export function PlatformProfile({ role }: { role: string }) {
  const [tab, setTab] = React.useState("date-personale");
  useReportBreadcrumbTrail(TAB_LABELS[tab]);

  const content =
    "flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0";

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <NMTabs value={tab} onValueChange={setTab} className="flex flex-1 flex-col">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-background px-8 pt-6">
          <NMTabsList>
            {Object.entries(TAB_LABELS).map(([value, label]) => (
              <NMTabsTrigger key={value} value={value}>
                {label}
              </NMTabsTrigger>
            ))}
          </NMTabsList>
          <SignOutButton />
        </div>

        <NMTabsContent value="date-personale" className={content}>
          <PersonalDetailsSection />
          <section className="grid max-w-xl gap-2 border-t border-border-muted pt-6">
            <NMLabel>Rol pe platformă</NMLabel>
            <p className="font-mono text-sm">{role}</p>
            <p className="font-mono text-xs text-faint">
              Rolul se stabilește în Echipa și decide ce ecrane vedeți.
            </p>
          </section>
        </NMTabsContent>

        <NMTabsContent value="preferinte" className={content}>
          <PreferencesSection />
        </NMTabsContent>

        <NMTabsContent value="notificari" className={content}>
          <section className="grid max-w-xl gap-4">
            <PushDeviceToggle
              enrolment={PLATFORM_PUSH}
              description="Aflați pe acest dispozitiv când sosește o cerere nouă de demo, chiar și când platforma este închisă."
            />
            <p className="font-mono text-xs text-faint">
              Dacă butonul nu apare, browserul nu permite notificări push sau ele nu sunt configurate pe server.
            </p>
          </section>
        </NMTabsContent>
      </NMTabs>
    </main>
  );
}
