import Link from "next/link";
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";

import type { SortDir } from "@/components/features/dashboard/day-sort";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

// The two lists on Azi — today's appointments and the drafts to review —
// share one header and one row (#170), so they read as the same kind of
// list: time on the left, who and what in the middle, a status badge on the
// right that turns into the call to action on hover.

export function DayListHeader({
  title,
  sort,
  sortHref,
  action,
}: {
  title: string;
  /** Omit to hide the sort control (an empty list has nothing to sort). */
  sort?: SortDir;
  sortHref?: string;
  action?: React.ReactNode;
}) {
  const Icon = sort === "desc" ? ArrowDownWideNarrow : ArrowUpNarrowWide;
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        {title}
      </h2>
      <div className="flex items-center gap-2">
        {sort && sortHref && (
          <Hint
            text={`${sort === "asc" ? "Cele mai vechi întâi" : "Cele mai noi întâi"}; apăsați ca să inversați ordinea`}
          >
            <Link
              href={sortHref}
              scroll={false}
              aria-label={`Sortare după dată: ${sort === "asc" ? "crescător" : "descrescător"}. Schimbați ordinea.`}
              className="inline-flex items-center gap-1.5 px-2 py-2 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
            >
              <Icon className="size-4" aria-hidden />
              {sort === "asc" ? "Crescător" : "Descrescător"}
            </Link>
          </Hint>
        )}
        {action}
      </div>
    </div>
  );
}

/**
 * One list on Azi: its header (title, sort, action) stays put and only the
 * rows under it scroll. The scroll only kicks in where the page gives the
 * section a height (side by side on a wide screen); stacked on a phone or a
 * tablet, the page scrolls as before.
 */
export function DaySection({ header, children }: { header: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex min-h-0 flex-col gap-2">
      {header}
      <div className="relative min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

export function DayList({ children }: { children: React.ReactNode }) {
  return <ul className="grid gap-px border border-border-muted bg-border-muted">{children}</ul>;
}

export function DayRow({
  href,
  lead,
  title,
  meta,
  extra,
  badge,
  hoverLabel,
  hint,
  aside,
}: {
  href: string;
  /** Short, tabular: an hour, or a day for an older draft. */
  lead: string;
  title: string;
  meta: string;
  /** A third line (the form readiness badge). */
  extra?: React.ReactNode;
  badge: string;
  hoverLabel: string;
  /** What opening the row leads to, beyond its hover label. Opens above the
   *  call to action at the row's right end. */
  hint?: string;
  /** Live controls under the row, outside its link (a Teleconsultație's state
   *  and «Intră în apel»). A waiting patient colours the whole row. */
  aside?: React.ReactNode;
}) {
  return (
    <li className="bg-card has-[[data-live=waiting]]:bg-success-soft">
      <Hint text={hint} align="end">
        <Link
          href={href}
          data-slot="day-row"
          // min-h: a draft row (two lines) is as tall as an appointment row
          // with its forms line, so both lists' rows match.
          className="group flex min-h-[5.8125rem] flex-wrap items-center justify-between gap-4 p-4 outline-none transition-colors duration-150 ease-out hover:bg-primary focus-visible:bg-primary"
        >
          <span className="flex min-w-0 items-center gap-4">
            <span className="w-12 shrink-0 font-mono text-sm tabular-nums text-foreground group-hover:text-white group-focus-visible:text-white">
              {lead}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-mono text-sm text-foreground group-hover:text-white group-focus-visible:text-white">
                {title}
              </span>
              {/* Secondary line and badge only lighten enough to stay legible
                  on the indigo hover, so the name and time still lead. */}
              <span className="block truncate font-mono text-[11px] uppercase tracking-[0.04em] text-faint group-hover:text-white/70 group-focus-visible:text-white/70">
                {meta}
              </span>
              {extra}
            </span>
          </span>

          {/* The badge becomes the call to action on hover. Both labels share
              ONE grid cell, so the badge is already as wide as the longer one
              and nothing shifts. Visibility rather than `hidden`: an unlayered
              .hidden injected by translation extensions outranks Tailwind. */}
          <span
            className={cn(
              "grid shrink-0 place-items-center bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground",
              "group-hover:bg-white/15 group-hover:text-white group-focus-visible:bg-white/15 group-focus-visible:text-white",
            )}
          >
            <span className="col-start-1 row-start-1 group-hover:invisible group-focus-visible:invisible">{badge}</span>
            <span className="invisible col-start-1 row-start-1 group-hover:visible group-focus-visible:visible">
              {hoverLabel}
            </span>
          </span>
        </Link>
      </Hint>
      {/* Under the row, aligned with the name: the row keeps its shape. */}
      {aside && <div className="-mt-2 pb-4 pl-20 pr-4 empty:hidden">{aside}</div>}
    </li>
  );
}
