import { notFound } from "next/navigation";

import {
  getInvoices,
  getUnbilledVisits,
} from "@/features/billing/server/invoiceActions";
import { formatAppTime } from "@/lib/datetime";
import { InvoiceTable } from "@/components/features/billing/InvoiceTable";

export const metadata = { title: "Facturi" };

// Invoicing settings (TASK-067). Admins see every practice invoice;
// physicians see only their own-appointment invoices (server-scoped). A
// caller with neither capability → 404.
export default async function InvoicingPage() {
  const [result, unbilled] = await Promise.all([
    getInvoices(),
    getUnbilledVisits(),
  ]);
  if (!result.ok) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-4xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Setări · Facturare
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Facturi</h1>
          <p className="text-sm text-muted-foreground">
            Facturile se generează automat din vizitele confirmate. Le puteți
            emite, anula sau descărca în PDF.
          </p>
        </header>
        {/* TASK-092 — documented-vs-billed, alert-only: the list points at
            visits, it never creates invoices. */}
        {unbilled.ok && unbilled.visits.length > 0 && (
          <section className="grid gap-2 border border-warning bg-warning/10 p-6">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-warning">
              Vizite confirmate fără factură ({unbilled.visits.length})
            </h2>
            <p className="text-sm text-muted-foreground">
              Semnal informativ — nimic nu se facturează automat. Cauze
              frecvente: tip de vizită fără preț sau consultație fără
              programare.
            </p>
            <ul className="grid gap-1">
              {unbilled.visits.slice(0, 10).map((v) => (
                <li key={v.visitId} className="flex flex-wrap justify-between gap-2 text-sm">
                  <span>
                    {v.patientName} · {v.physicianName}
                    {v.visitTypeName ? ` · ${v.visitTypeName}` : " · fără programare"}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatAppTime(v.confirmedAt, "d MMM yyyy")}
                  </span>
                </li>
              ))}
            </ul>
            {unbilled.visits.length > 10 && (
              <p className="text-xs text-faint">
                … și încă {unbilled.visits.length - 10}.
              </p>
            )}
          </section>
        )}
        <InvoiceTable invoices={result.invoices} />
      </div>
    </main>
  );
}
