import { redirect } from "next/navigation";

import { InboxList } from "@/components/features/messages/InboxList";
import { canOpen, homeFor } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { listInboxForContext } from "@/features/messages/server/inbox";

// Mesaje (ticket #90): what the patients wrote to the Recepție from the
// portal. The Recepție and the Admini only; the database refuses everyone
// else (0125), and the clinical staff does not see the page.
export default async function MessagesLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getPracticeContext();
  if (!canOpen(ctx, "messages")) redirect(homeFor(ctx));
  const threads = await listInboxForContext(ctx);
  return (
    <main className="flex flex-1 flex-col overflow-hidden">
      <header className="grid shrink-0 gap-1 border-b border-border-muted p-8 pb-6">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Mesaje</p>
        <h1 className="font-sans text-2xl font-bold tracking-tight">Mesaje de la pacienți</h1>
        <p className="text-sm text-muted-foreground">Ce v-au scris pacienții din portal: programări și întrebări administrative.</p>
      </header>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="min-h-0 overflow-y-auto">
          <InboxList threads={threads} />
        </div>
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </div>
    </main>
  );
}
