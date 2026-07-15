import { Card } from "@/components/ui/card";
import type { PlatformOverview } from "@/features/platform/server/today";

export function OnboardingFunnel({
  funnel,
}: {
  funnel: PlatformOverview["funnel"];
}) {
  const max = Math.max(1, ...funnel.map((f) => f.count));
  return (
    <Card className="gap-3 p-4">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Onboarding
      </h2>
      <div className="flex flex-col gap-2">
        {funnel.map((f) => (
          <div key={f.state} className="flex items-center gap-3">
            <span className="w-40 shrink-0 font-mono text-xs uppercase tracking-[0.04em]">
              {f.label}
            </span>
            <div className="h-4 flex-1 overflow-hidden rounded-sm bg-muted">
              <div
                className="h-full bg-primary"
                style={{ width: `${(f.count / max) * 100}%` }}
              />
            </div>
            <span className="w-8 shrink-0 text-right font-mono text-xs tabular-nums">
              {f.count}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
