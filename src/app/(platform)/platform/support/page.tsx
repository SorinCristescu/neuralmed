import { SupportTicketsTable } from "@/components/features/support/SupportTicketsTable";
import { listTicketsForPlatform } from "@/features/support/server/platform";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Suport" };

// Platformă › Suport (#225, docs/plans/suport-cabinete.md): the sesizări of
// the cabinets and of the demo, with their number, origin and state.
export default async function PlatformSupportPage() {
  await requirePlatformCap("support");
  const tickets = await listTicketsForPlatform();
  const unread = tickets.filter((t) => t.unread).length;
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <header className="grid shrink-0 gap-1">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            Sesizări ({tickets.length}
            {unread > 0 ? ` · ${unread} necitite` : ""})
          </h1>
          <p className="text-sm text-muted-foreground">
            Erori, îmbunătățiri, funcționalități noi și întrebări trimise din cabinete și din demo. Deschideți una ca să
            răspundeți, să-i schimbați starea sau să creați un issue în GitHub.
          </p>
        </header>
        <SupportTicketsTable tickets={tickets} />
      </div>
    </main>
  );
}
