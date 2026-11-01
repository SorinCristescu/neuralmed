import Link from "next/link";

import { StatusBadge, fmtSupportDate } from "@/components/features/support/support-display";
import type { PlatformTicketRow } from "@/features/support/server/platform";
import { SUPPORT_CATEGORY_LABEL, formatTicketNumber } from "@/features/support/support";

/** Platformă › Clienți › a cabinet: its sesizări (#225). */
export function ClientSupportSection({ tickets }: { tickets: PlatformTicketRow[] }) {
  return (
    <section className="mt-10 grid gap-3" aria-labelledby="client-suport">
      <h2 id="client-suport" className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Suport ({tickets.length})
      </h2>
      {tickets.length === 0 ? (
        <p className="font-mono text-xs text-faint">Nicio sesizare de la acest cabinet.</p>
      ) : (
        <ul className="grid border border-border-muted">
          {tickets.map((t) => (
            <li key={t.id} className="border-b border-dashed border-border-muted last:border-b-0">
              <Link
                href={`/platform/support/${t.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 transition-colors duration-150 hover:bg-surface-deep"
              >
                <span className="font-mono text-xs text-primary">{formatTicketNumber(t.number)}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{t.subject}</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                  {SUPPORT_CATEGORY_LABEL[t.category]}
                </span>
                <StatusBadge status={t.status} />
                <span className="font-mono text-[10px] text-muted-foreground">{fmtSupportDate(t.lastMessageAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
