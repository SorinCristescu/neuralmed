import { NewTicketDialog } from "@/components/features/support/NewTicketDialog";
import { SupportList } from "@/components/features/support/SupportList";
import { requirePage } from "@/lib/auth/page-scope";
import { supportViewer } from "@/features/support/server/viewer";

// Suport (#224, docs/plans/suport-cabinete.md): the cabinet admin's sesizări
// to the NeuralMed team, each with its number and its thread.
export default async function SupportLayout({ children }: { children: React.ReactNode }) {
  await requirePage("support");
  const viewer = await supportViewer();
  const tickets = viewer ? await viewer.list() : [];
  return (
    <main className="flex flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-4 border-b border-border-muted p-8 pb-6">
        <div className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Suport</p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Sesizări către NeuralMed</h1>
          <p className="text-sm text-muted-foreground">Erori, îmbunătățiri și funcționalități noi. Fiecare sesizare are un număr și o conversație cu echipa.</p>
        </div>
        <NewTicketDialog />
      </header>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="min-h-0 overflow-y-auto">
          <SupportList tickets={tickets} />
        </div>
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </div>
    </main>
  );
}
