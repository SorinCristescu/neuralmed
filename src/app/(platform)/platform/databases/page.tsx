import Link from "next/link";

import { requirePlatformCap } from "@/lib/auth/platform-context";
import { listOpenAnomalies, listSourceStatus } from "@/features/medicines/server/anomalies";
import {
  listDemoRequests,
  listLabSourceStatus,
  listNewsletters,
} from "@/features/platform/server/databases";
import { ResyncButton } from "@/components/features/medicines/ResyncButton";
import { MedicinesTable } from "@/components/features/platform/MedicinesTable";
import { LabTestsTable } from "@/components/features/platform/LabTestsTable";
import { LabResyncButton } from "@/components/features/platform/LabResyncButton";
import { DefaultTemplatesTable } from "@/components/features/platform/DefaultTemplatesTable";
import { VoicesTable } from "@/components/features/platform/VoicesTable";
import { NewslettersTable } from "@/components/features/platform/NewslettersTable";
import { DemoRequestsTable } from "@/components/features/platform/DemoRequestsTable";
import { listPlatformTemplates } from "@/features/platform/server/formTemplates";
import { listVoicesWithUsage } from "@/features/assistant/server/voiceStore";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";
import { TrailTabs } from "@/components/features/nav/TrailTabs";

const LAB_SOURCE_LABEL: Record<string, string> = {
  synevo: "Synevo",
  medlife: "MedLife",
};

export const metadata = { title: "Baze de date" };
export const dynamic = "force-dynamic";

// Tab labels, shared by the triggers and the top-bar breadcrumb.
const TABS = {
  formulare: "Formulare",
  lab: "Lab",
  medicamente: "Medicamente",
  voci: "Voci",
  newslettere: "Newslettere",
  "cereri-demo": "Cereri demo",
} as const;

const OUTCOME_LABEL: Record<string, string> = {
  applied: "aplicat",
  unchanged: "fără schimbări",
  escalated: "escaladat",
  failed: "eșuat",
  source_unavailable: "sursă indisponibilă",
};

export default async function PlatformDatabasesPage() {
  await requirePlatformCap("databases");
  const [status, anomalies, labStatus, templates, voiceList, platformCtx, newsletterList, demoRequestList] =
    await Promise.all([
      listSourceStatus(),
      listOpenAnomalies(),
      listLabSourceStatus(),
      listPlatformTemplates(),
      listVoicesWithUsage(),
      getPlatformContext(),
      listNewsletters(),
      listDemoRequests(),
    ]);
  const anmdmr = status[0]; // ANMDMR is the only medicines source
  const labTotal = labStatus.reduce((sum, s) => sum + s.count, 0);

  return (
    <main className="flex h-screen flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <TrailTabs defaultValue="medicamente" labels={TABS} className="min-h-0 flex-1">
          <NMTabsList>
            {Object.entries(TABS).map(([value, label]) => (
              <NMTabsTrigger key={value} value={value}>
                {label}
              </NMTabsTrigger>
            ))}
          </NMTabsList>

          <NMTabsContent value="formulare" className="flex min-h-0 flex-1 flex-col">
            <DefaultTemplatesTable
              templates={templates}
              canEdit={!!platformCtx?.isSuperAdmin}
            />
          </NMTabsContent>
          <NMTabsContent value="lab" className="flex min-h-0 flex-1 flex-col gap-4 pt-4">
            {/* Lab catalogue — per-source status + full table */}
            <section className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border bg-card px-4 py-3">
              <h2 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
                Catalog analize
              </h2>
              <span className="font-mono text-xs text-muted-foreground">
                {labTotal === 0
                  ? "niciun test"
                  : labStatus
                      .map(
                        (s) =>
                          `${LAB_SOURCE_LABEL[s.source] ?? s.source}: ${s.count}` +
                          (s.lastSyncedAt
                            ? ` (${new Date(s.lastSyncedAt).toLocaleDateString("ro-RO")})`
                            : ""),
                      )
                      .join(" · ")}
              </span>
              <LabResyncButton />
            </section>

            <section className="flex min-h-0 flex-1 flex-col gap-3">
              <LabTestsTable />
            </section>
          </NMTabsContent>

          <NMTabsContent value="medicamente" className="flex min-h-0 flex-1 flex-col gap-4 pt-4">
            {/* Nomenclator ANMDMR — status + re-sync + anomaly link, one line */}
            <section className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border bg-card px-4 py-3">
              <h2 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
                Nomenclator ANMDMR
              </h2>
              <span className="font-mono text-xs text-muted-foreground">
                {anmdmr?.lastSuccessAt
                  ? `sincronizat ${new Date(anmdmr.lastSuccessAt).toLocaleDateString("ro-RO")}`
                  : "nesincronizat"}
                {anmdmr?.lastOutcome &&
                anmdmr.lastOutcome !== "applied" &&
                anmdmr.lastOutcome !== "unchanged"
                  ? ` · ultima rulare: ${OUTCOME_LABEL[anmdmr.lastOutcome] ?? anmdmr.lastOutcome}`
                  : ""}
              </span>
              <ResyncButton />
              {anomalies.length > 0 && (
                <Link
                  href="/platform/databases/anomalies"
                  className="ml-auto flex items-center gap-2 text-sm text-amber-700 underline underline-offset-2 hover:text-foreground dark:text-amber-500"
                >
                  ⚠ {anomalies.length}{" "}
                  {anomalies.length === 1 ? "anomalie" : "anomalii"} → rezolvă
                </Link>
              )}
            </section>

            {/* Full nomenclator list — fills remaining height; body scrolls */}
            <section className="flex min-h-0 flex-1 flex-col gap-3">
              <MedicinesTable />
            </section>
          </NMTabsContent>

          <NMTabsContent value="voci" className="flex min-h-0 flex-1 flex-col pt-4">
            <VoicesTable
              voices={voiceList}
              canEdit={!!platformCtx?.isSuperAdmin}
            />
          </NMTabsContent>

          <NMTabsContent value="newslettere" className="flex min-h-0 flex-1 flex-col pt-4">
            <NewslettersTable rows={newsletterList} />
          </NMTabsContent>

          <NMTabsContent value="cereri-demo" className="flex min-h-0 flex-1 flex-col pt-4">
            <DemoRequestsTable rows={demoRequestList} />
          </NMTabsContent>
        </TrailTabs>
      </div>
    </main>
  );
}
