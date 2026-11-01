"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { previewOf } from "@/features/messages/messages";
import type { InboxThread } from "@/features/messages/server/inbox";
import { formatAppTime, isAppToday, toAppTime } from "@/lib/datetime";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

// The cabinet's inbox (ticket #90): one row per Pacient who wrote, the unread
// first. On a narrow screen the list gives way to the open thread.

const when = (iso: string) => (isAppToday(toAppTime(iso)) ? formatAppTime(iso, "HH:mm") : formatAppTime(iso, "d MMM"));

export function InboxList({ threads }: { threads: InboxThread[] }) {
  const path = usePathname();
  const open = path.split("/")[2] ?? null;
  return (
    <nav aria-label="Conversații" className={cn("min-w-0 border-border-muted lg:border-r", open && "hidden lg:block")} data-doc="casuta-mesaje">
      {threads.length === 0 ? (
        <p className="p-6 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Niciun mesaj de la pacienți</p>
      ) : (
        <ul className="grid">
          {threads.map((t) => {
            const on = t.patientId === open;
            return (
              <li key={t.patientId} className="border-b border-border-muted">
                <Hint text="Citiți conversația și răspundeți; se marchează ca citită" side="right">
                  <Link
                    href={`/mesaje/${t.patientId}`}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "grid min-w-0 gap-1 px-4 py-3 transition-colors duration-150 hover:bg-surface-deep",
                      on && "bg-surface-card",
                    )}
                  >
                    <span className="flex min-w-0 items-baseline justify-between gap-3">
                      <span className={cn("min-w-0 truncate text-sm", t.unread > 0 ? "font-semibold" : "font-medium")}>{t.patientName}</span>
                      <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">{when(t.last.createdAt)}</span>
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-xs text-muted-foreground">{previewOf(t.last, "practice")}</span>
                      {t.unread > 0 && (
                        <span className="shrink-0 bg-primary px-1.5 font-mono text-[10px] leading-5 text-white" aria-label={`${t.unread} necitite`}>
                          {t.unread}
                        </span>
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
