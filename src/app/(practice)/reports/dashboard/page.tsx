import Link from "next/link";
import { notFound } from "next/navigation";

import { getDashboardTrends } from "@/features/reports/server/actions";

export const metadata = { title: "Tablou de bord" };

// Practice dashboard (TASK-091): six-month trends from tier1 aggregates
// only — revenue (role-scoped), no-show rate, booked hours. Charts are
// plain CSS bars (no chart library — the TASK-080 bundle budget).

function ron(cents: number): string {
  return `${(cents / 100).toLocaleString("ro-RO")} RON`;
}

function monthLabel(month: string): string {
  const [y, m] = month.split("-");
  const names = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"];
  return `${names[Number(m) - 1] ?? m} ${y.slice(2)}`;
}

function BarChart({
  points,
  format,
}: {
  points: { label: string; value: number; secondary?: number }[];
  format: (v: number) => string;
}) {
  const max = Math.max(1, ...points.map((p) => p.value));
  return (
    <div className="flex items-end gap-3" style={{ minHeight: "8rem" }}>
      {points.map((p) => (
        <div key={p.label} className="grid flex-1 content-end gap-1 text-center">
          <p className="font-mono text-[10px] text-faint">{format(p.value)}</p>
          <div
            className="mx-auto w-full max-w-10 bg-primary/80"
            style={{ height: `${Math.round((p.value / max) * 96) + 4}px` }}
            role="img"
            aria-label={`${p.label}: ${format(p.value)}`}
          />
          {p.secondary !== undefined && p.secondary > 0 && (
            <div
              className="mx-auto w-full max-w-10 bg-warning/70"
              style={{ height: `${Math.round((p.secondary / max) * 96)}px` }}
              role="img"
              aria-label={`${p.label} (secundar): ${format(p.secondary)}`}
            />
          )}
          <p className="font-mono text-[10px] uppercase text-faint">{p.label}</p>
        </div>
      ))}
    </div>
  );
}

export default async function DashboardTrendsPage() {
  const trends = await getDashboardTrends();
  if (!trends) notFound();

  const noShowPoints = trends.scheduling.map((m) => ({
    label: monthLabel(m.month),
    value: m.total,
    secondary: m.noShow,
  }));

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-4xl gap-8 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Rapoarte · Tablou de bord
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Tendințe pe ultimele 6 luni
          </h1>
          <p className="text-sm text-muted-foreground">
            Agregate operaționale și financiare — detaliile pe rapoartele din{" "}
            <Link href="/reports" className="underline underline-offset-4">
              secțiunea Rapoarte
            </Link>
            .
          </p>
        </header>

        <section className="grid gap-3 border border-border-muted bg-card p-6">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Programări (bare pline) și neprezentări (bare galbene)
          </h2>
          {noShowPoints.length === 0 ? (
            <p className="text-sm text-faint">
              Nu există programări în ultimele 6 luni.
            </p>
          ) : (
            <BarChart points={noShowPoints} format={(v) => String(v)} />
          )}
        </section>

        {trends.revenue && (
          <section className="grid gap-3 border border-border-muted bg-card p-6">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              Venituri facturate pe lună
            </h2>
            {trends.revenue.byMonth.length === 0 ? (
              <p className="text-sm text-faint">
                Nicio factură emisă în ultimele 6 luni.
              </p>
            ) : (
              <BarChart
                points={trends.revenue.byMonth.map((m) => ({
                  label: monthLabel(m.month),
                  value: m.issuedCents,
                }))}
                format={ron}
              />
            )}
            <p className="text-sm text-muted-foreground">
              Total emis: {ron(trends.revenue.totalCents)} · Încasat:{" "}
              {ron(trends.revenue.paidCents)}
            </p>
          </section>
        )}

        <section className="grid gap-3 border border-border-muted bg-card p-6">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Ore rezervate per medic (perioada curentă)
          </h2>
          {trends.utilization.length === 0 ? (
            <p className="text-sm text-faint">Niciun medic cu program definit.</p>
          ) : (
            <ul className="grid gap-2">
              {trends.utilization.map((u) => (
                <li key={u.physicianName} className="flex items-center justify-between text-sm">
                  <span>{u.physicianName}</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {u.appointments} programări · {u.bookedHours} h
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
