import { Card } from "@/components/ui/card";
import type { PlatformOverview } from "@/features/platform/server/today";

const TILES: { key: keyof PlatformOverview["kpis"]; label: string }[] = [
  { key: "totalClients", label: "Clienți total" },
  { key: "activeClients", label: "Activi" },
  { key: "onboardingClients", label: "În onboarding" },
  { key: "newClientsThisWeek", label: "Noi (7 zile)" },
  { key: "userAccounts", label: "Utilizatori" },
  { key: "openAnomalies", label: "Anomalii deschise" },
];

export function KpiTiles({ kpis }: { kpis: PlatformOverview["kpis"] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {TILES.map((t) => (
        <Card key={t.key} className="gap-1 p-4">
          <span className="font-mono text-3xl font-semibold tabular-nums">
            {kpis[t.key]}
          </span>
          <span className="font-mono text-[0.7rem] uppercase tracking-[0.04em] text-muted-foreground">
            {t.label}
          </span>
        </Card>
      ))}
    </div>
  );
}
