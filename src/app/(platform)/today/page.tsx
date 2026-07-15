import { KpiTiles } from "@/components/features/platform/KpiTiles";
import { OnboardingFunnel } from "@/components/features/platform/OnboardingFunnel";
import { Card } from "@/components/ui/card";
import { getPlatformOverview } from "@/features/platform/server/today";

export const metadata = { title: "Azi" };

export default async function TodayPage() {
  const overview = await getPlatformOverview();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-6 p-8">
        <KpiTiles kpis={overview.kpis} />
        <div className="grid gap-4 lg:grid-cols-2">
          <OnboardingFunnel funnel={overview.funnel} />
          <Card className="gap-3 p-4">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              De făcut
            </h2>
            <ul className="flex flex-col gap-2">
              {overview.todos.map((t) => (
                <li
                  key={t.label}
                  className="flex items-center justify-between font-mono text-xs uppercase tracking-[0.04em]"
                >
                  <span>{t.label}</span>
                  <span className="tabular-nums">{t.count}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </main>
  );
}
