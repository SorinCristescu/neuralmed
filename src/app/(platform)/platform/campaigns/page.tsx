import { notFound } from "next/navigation";

import { CampaignBoard } from "@/components/features/platform/CampaignBoard";
import { DemoBookingsList } from "@/components/features/platform/DemoBookingsList";
import { getCampaignTargets } from "@/features/platform/server/campaignActions";
import { getDemoBookings } from "@/features/platform/server/demoActions";

export const metadata = { title: "Campanii" };
export const dynamic = "force-dynamic";

// Campaigns/CRM (W4 — TASK-113): entity-first prospecting per
// docs/playbook-prospectare-conforma.md. Marketer-gated; NO automated
// outreach exists here — the tool records human outreach and enforces the
// opt-out registry.
export default async function PlatformCampaignsPage() {
  const [targets, demos] = await Promise.all([
    getCampaignTargets(),
    getDemoBookings(),
  ]);
  if (!targets) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Platformă · Campanii
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Prospectare cabinete
          </h1>
          <p className="text-sm text-muted-foreground">
            Evidență pe ENTITATE (CUI), în temeiul interesului legitim — date
            de contact minimizate (linia recepției, adrese de rol), registru
            de opt-out respectat la fiecare pas de contactare. Nicio trimitere
            automată din această unealtă.
          </p>
        </header>
        {demos && <DemoBookingsList initial={demos} />}
        <CampaignBoard initialTargets={targets} />
      </div>
    </main>
  );
}
