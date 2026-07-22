import { notFound } from "next/navigation";

import { getPlatformReports } from "@/features/platform/server/reports";

export const metadata = { title: "Rapoarte platformă" };
export const dynamic = "force-dynamic";

// Platform cross-client reports (TASK-114): tier1 aggregates + the nightly
// rollup's tier2 COUNTS. Plain lists over chart libraries (bundle budget).

function Series({
  title,
  points,
  note,
}: {
  title: string;
  points: { label: string; count: number }[];
  note?: string;
}) {
  const max = Math.max(1, ...points.map((p) => p.count));
  return (
    <section className="grid gap-3 border border-border-muted bg-card p-6">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        {title}
      </h2>
      {points.length === 0 ? (
        <p className="text-sm text-faint">Fără date încă.</p>
      ) : (
        <ul className="grid gap-1">
          {points.map((p) => (
            <li key={p.label} className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0 font-mono text-xs text-faint">{p.label}</span>
              <span
                className="h-4 bg-primary/70"
                style={{ width: `${Math.round((p.count / max) * 100)}%`, minWidth: p.count > 0 ? 4 : 0 }}
                role="img"
                aria-label={`${p.label}: ${p.count}`}
              />
              <span className="font-mono text-xs">{p.count}</span>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="text-[11px] text-faint">{note}</p>}
    </section>
  );
}

export default async function PlatformReportsPage() {
  const data = await getPlatformReports();
  if (!data) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Platformă · Rapoarte
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Rapoarte transversale
          </h1>
        </header>
        <Series
          title="Cabinete noi pe lună (12 luni)"
          points={data.signupsByMonth.map((r) => ({ label: r.month, count: r.count }))}
        />
        <Series
          title="Stadii de configurare (acum)"
          points={data.onboardingStates.map((r) => ({ label: r.state, count: r.count }))}
        />
        <Series
          title="Programări pe lună (toate cabinetele, 6 luni)"
          points={data.appointmentsByMonth.map((r) => ({ label: r.month, count: r.count }))}
        />
        <Series
          title="Note confirmate pe săptămână (12 săptămâni)"
          points={data.confirmedNotesByWeek.map((r) => ({ label: r.week, count: r.count }))}
          note="Sursă: agregarea nocturnă — doar numărători; conținutul clinic nu părăsește niciodată tier2."
        />
      </div>
    </main>
  );
}
