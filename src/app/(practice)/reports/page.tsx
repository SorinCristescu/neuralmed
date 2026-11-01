import { notFound } from "next/navigation";

import { ReportsDashboard } from "@/components/features/reports/ReportsDashboard";
import { presetRange } from "@/components/features/reports/period";
import { getReportsSeries } from "@/features/reports/server/actions";

export const metadata = { title: "Rapoarte" };

// Reports (TASK-069/070 + interactive dashboard): one filter bar (period,
// doctor, specialty), three tabs — Operațional, Clinic, Export.
// The server action assembles only the role-appropriate series; the client
// refetches on filter change.
export default async function ReportsPage() {
  const range = presetRange("1m");
  const initial = await getReportsSeries(range);
  if (!initial) notFound();

  return (
    // The page itself does not scroll: the header, filter bar and tab strip
    // are pinned and the tab content scrolls inside the dashboard.
    <main className="flex flex-1 flex-col overflow-hidden">
      <div className="flex w-full max-w-6xl flex-1 flex-col gap-6 overflow-hidden p-8 pb-0">
        <header className="grid shrink-0 gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Rapoarte</p>
          {initial.aiUsage === "cabinet" ? (
            <>
              <h1 className="font-sans text-2xl font-bold tracking-tight">Activitatea cabinetului</h1>
              <p className="text-sm text-muted-foreground">
                Programări, consultații și utilizarea AI — filtrate pe perioadă, medic și specialitate.
              </p>
            </>
          ) : (
            <>
              <h1 className="font-sans text-2xl font-bold tracking-tight">Activitatea dumneavoastră</h1>
              <p className="text-sm text-muted-foreground">
                Programările și consultațiile dumneavoastră, cu notele Scrib AI — filtrate pe perioadă.
              </p>
            </>
          )}
        </header>
        <ReportsDashboard
          initial={initial}
          initialFilters={{ preset: "1m", ...range, physicianId: null, specialty: null }}
        />
      </div>
    </main>
  );
}
