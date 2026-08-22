import { notFound } from "next/navigation";

import { ReportsDashboard } from "@/components/features/reports/ReportsDashboard";
import { presetRange } from "@/components/features/reports/period";
import { getReportsSeries } from "@/features/reports/server/actions";

export const metadata = { title: "Rapoarte" };

// Reports (TASK-069/070 + interactive dashboard): one filter bar (period,
// doctor, specialty), four tabs — Operațional, Clinic, Financiar, Export.
// The server action assembles only the role-appropriate series; the client
// refetches on filter change.
export default async function ReportsPage() {
  const range = presetRange("1m");
  const initial = await getReportsSeries(range);
  if (!initial) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-6xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Rapoarte</p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Activitatea cabinetului</h1>
          <p className="text-sm text-muted-foreground">
            Programări, consultații, utilizare AI și venituri — filtrate pe perioadă, medic și specialitate.
          </p>
        </header>
        <ReportsDashboard
          initial={initial}
          initialFilters={{ preset: "1m", ...range, physicianId: null, specialty: null }}
        />
      </div>
    </main>
  );
}
