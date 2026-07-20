import { notFound } from "next/navigation";

import { getBillingSnapshot } from "@/features/billing/server/actions";
import { BillingPanel } from "@/components/features/billing/BillingPanel";

export const metadata = { title: "Facturare" };

// Billing settings (TASK-064). Admin-only — a non-admin snapshot is null →
// 404 (don't reveal the surface). Plan selection opens Stripe Checkout;
// once subscribed, the Customer Portal handles cards/invoices.
export default async function BillingSettingsPage() {
  const snapshot = await getBillingSnapshot();
  if (!snapshot) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Setări · Facturare
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Abonament
          </h1>
          <p className="text-sm text-muted-foreground">
            Planul de bază include locul medicului titular; fiecare medic
            suplimentar se adaugă automat ca loc pe abonament.
          </p>
        </header>
        <BillingPanel snapshot={snapshot} />
      </div>
    </main>
  );
}
