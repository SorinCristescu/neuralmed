import { notFound } from "next/navigation";

import { listClientSubscriptions } from "@/features/platform/server/billing";

export const metadata = { title: "Facturare clienți" };
export const dynamic = "force-dynamic";

// Platform billing view (TASK-110): read-only subscription state per
// client. Mutations happen in the Stripe dashboard; the webhook syncs.

const STATUS_LABEL: Record<string, string> = {
  active: "activ",
  trialing: "în probă",
  past_due: "plată restantă",
  grace: "grație (doar citire)",
  none: "fără abonament",
};

export default async function PlatformBillingPage() {
  const rows = await listClientSubscriptions();
  if (!rows) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Platformă · Facturare
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Abonamente clienți
          </h1>
          <p className="text-sm text-muted-foreground">
            Vizualizare — modificările de abonament se fac din Stripe;
            webhook-ul sincronizează starea.
          </p>
        </header>

        <div className="grid gap-px border border-border-muted bg-border-muted">
          {rows.map((row) => (
            <div
              key={row.practiceId}
              className="flex flex-wrap items-center justify-between gap-2 bg-card p-3"
            >
              <div className="grid gap-0.5">
                <p className="text-sm">{row.name}</p>
                <p className="font-mono text-[11px] text-faint">
                  {row.tier} · {STATUS_LABEL[row.billingStatus] ?? row.billingStatus}
                  {row.graceUntil &&
                    ` · grație până la ${new Date(row.graceUntil).toLocaleDateString("ro-RO")}`}
                  {` · ${row.physicianCount} ${row.physicianCount === 1 ? "medic" : "medici"}`}
                </p>
              </div>
              {row.stripeCustomerId && (
                <a
                  href={`https://dashboard.stripe.com/customers/${row.stripeCustomerId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm underline underline-offset-4"
                >
                  Stripe ↗
                </a>
              )}
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
