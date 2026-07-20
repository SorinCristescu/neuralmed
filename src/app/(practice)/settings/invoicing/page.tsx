import { notFound } from "next/navigation";

import { getInvoices } from "@/features/billing/server/invoiceActions";
import { InvoiceTable } from "@/components/features/billing/InvoiceTable";

export const metadata = { title: "Facturi" };

// Invoicing settings (TASK-067). Admins see every practice invoice;
// physicians see only their own-appointment invoices (server-scoped). A
// caller with neither capability → 404.
export default async function InvoicingPage() {
  const result = await getInvoices();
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
        <InvoiceTable invoices={result.invoices} />
      </div>
    </main>
  );
}
