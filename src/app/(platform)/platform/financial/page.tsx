import { notFound } from "next/navigation";

import { getFinancialOverview } from "@/features/platform/server/billing";

export const metadata = { title: "Financiar" };
export const dynamic = "force-dynamic";

// Platform financial view (TASK-111): tier1 aggregates only. The MRR figure
// is explicitly an at-list-price ESTIMATE until Stripe seat quantities are
// read live.

function eur(cents: number): string {
  return `${(cents / 100).toLocaleString("ro-RO")} EUR`;
}
function ron(cents: number): string {
  return `${(cents / 100).toLocaleString("ro-RO")} RON`;
}

export default async function PlatformFinancialPage() {
  const data = await getFinancialOverview();
  if (!data) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-4xl gap-8 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Platformă · Financiar
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Financiar</h1>
        </header>

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="border border-border-muted bg-card p-4">
            <p className="font-mono text-[11px] uppercase text-faint">
              MRR estimat (preț de listă, fără locuri suplimentare)
            </p>
            <p className="mt-1 text-2xl font-bold">{eur(data.estimatedMrrEurCents)}</p>
          </div>
          <div className="border border-border-muted bg-card p-4">
            <p className="font-mono text-[11px] uppercase text-faint">
              Renunțări (90 de zile)
            </p>
            <p className="mt-1 text-2xl font-bold">{data.churnEvents90d}</p>
          </div>
          <div className="border border-border-muted bg-card p-4">
            <p className="font-mono text-[11px] uppercase text-faint">Mix planuri</p>
            <p className="mt-1 text-sm">
              {data.tierMix.map((t) => `${t.tier}: ${t.count}`).join(" · ") || "—"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {data.statusMix.map((s) => `${s.status}: ${s.count}`).join(" · ")}
            </p>
          </div>
        </section>

        <section className="grid gap-3 border border-border-muted bg-card p-6">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Facturi emise de cabinete (volum de utilizare, 6 luni)
          </h2>
          {data.invoiceVolume.length === 0 ? (
            <p className="text-sm text-faint">Nicio factură emisă încă.</p>
          ) : (
            <ul className="grid gap-1">
              {data.invoiceVolume.map((v) => (
                <li key={v.month} className="flex justify-between text-sm">
                  <span className="font-mono text-xs">{v.month}</span>
                  <span>
                    {v.count} facturi · {ron(v.totalCents)}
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
