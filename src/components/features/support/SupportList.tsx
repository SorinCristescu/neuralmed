"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Hint } from "@/components/ui/hint";
import {
  SUPPORT_CATEGORY_LABEL,
  SUPPORT_STATUS_LABEL,
  formatTicketNumber,
  type SupportTicketSummary,
} from "@/features/support/support";
import { formatAppTime, isAppToday, toAppTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";

// The cabinet's sesizări (#224): number, subject, type, state and the latest
// activity; a dot marks a reply from the NeuralMed team not read yet. On a
// narrow screen the list gives way to the open sesizare.

const when = (iso: string) => (isAppToday(toAppTime(iso)) ? formatAppTime(iso, "HH:mm") : formatAppTime(iso, "d MMM"));

export function SupportList({ tickets }: { tickets: SupportTicketSummary[] }) {
  const path = usePathname();
  const open = path.split("/")[2] ?? null;
  return (
    <nav aria-label="Sesizări" className={cn("min-w-0 border-border-muted lg:border-r", open && "hidden lg:block")} data-doc="lista-sesizari">
      {tickets.length === 0 ? (
        <p className="p-6 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Nicio sesizare trimisă</p>
      ) : (
        <ul className="grid">
          {tickets.map((t) => {
            const on = t.id === open;
            return (
              <li key={t.id} className="border-b border-border-muted">
                <Hint text="Deschideți sesizarea: conversația cu echipa NeuralMed" side="right">
                  <Link
                    href={`/support/${t.id}`}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "grid min-w-0 gap-1 px-4 py-3 transition-colors duration-150 hover:bg-surface-deep",
                      on && "bg-surface-card",
                    )}
                  >
                    <span className="flex min-w-0 items-baseline justify-between gap-3">
                      <span className={cn("min-w-0 truncate text-sm", t.unread ? "font-semibold" : "font-medium")}>{t.subject}</span>
                      <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">{when(t.lastMessageAt)}</span>
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-3">
                      <span className="min-w-0 truncate font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                        {formatTicketNumber(t.number)} · {SUPPORT_CATEGORY_LABEL[t.category]} · {SUPPORT_STATUS_LABEL[t.status]}
                      </span>
                      {t.unread && (
                        <span className="size-2 shrink-0 bg-primary" role="img" aria-label="Răspuns necitit" />
                      )}
                    </span>
                  </Link>
                </Hint>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
