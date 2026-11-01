"use client";

import * as React from "react";
import Link from "next/link";

import { FilterSearch, FilterSelect } from "@/components/features/platform/TableFilters";
import { SourceBadge, StatusBadge, fmtSupportDate, originOf } from "@/components/features/support/support-display";
import type { PlatformTicketRow } from "@/features/support/server/platform";
import {
  SUPPORT_CATEGORIES,
  SUPPORT_CATEGORY_LABEL,
  SUPPORT_STATUSES,
  SUPPORT_STATUS_LABEL,
  formatTicketNumber,
  type SupportCategory,
  type SupportStatus,
} from "@/features/support/support";
import { cn } from "@/lib/utils";

// Platformă › Suport (#225): every sesizare, the latest activity first. A
// demo sesizare is unmistakable (DEMO badge, warning-coloured left edge);
// a dot marks a cabinet message the team has not read. Search matches the
// number, subject, cabinet, sender and e-mail.

type SourceFilter = "all" | "cabinet" | "demo";
const SOURCE_LABEL: Record<SourceFilter, string> = { all: "Toate", cabinet: "Cabinete reale", demo: "Demo" };

const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const HEADERS = ["Nr.", "Sursă", "Cabinet / Prospect", "Trimis de", "Tip", "Subiect", "Stare", "Primită", "Ultima activitate"];

export function SupportTicketsTable({ tickets }: { tickets: PlatformTicketRow[] }) {
  const [query, setQuery] = React.useState("");
  const [source, setSource] = React.useState<SourceFilter>("all");
  const [category, setCategory] = React.useState<"all" | SupportCategory>("all");
  const [status, setStatus] = React.useState<"all" | SupportStatus>("all");

  const needle = fold(query.trim());
  const matching = (f: { source?: SourceFilter; category?: "all" | SupportCategory; status?: "all" | SupportStatus }) => {
    const s = f.source ?? source;
    const c = f.category ?? category;
    const st = f.status ?? status;
    return tickets.filter(
      (t) =>
        (s === "all" || t.source === s) &&
        (c === "all" || t.category === c) &&
        (st === "all" || t.status === st) &&
        (!needle ||
          fold([formatTicketNumber(t.number), t.subject, originOf(t), t.senderName, t.senderEmail ?? ""].join(" ")).includes(needle)),
    );
  };
  const shown = matching({});

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="grid shrink-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        <FilterSearch
          id="support-search"
          placeholder="Număr, subiect, cabinet, expeditor sau e-mail…"
          value={query}
          onChange={setQuery}
          className="sm:col-span-2 lg:col-span-1"
        />
        <FilterSelect
          id="support-filter-source"
          label="Sursă"
          options={["all", "cabinet", "demo"] as const}
          labels={SOURCE_LABEL}
          value={source}
          onChange={setSource}
          count={(v) => matching({ source: v }).length}
        />
        <FilterSelect
          id="support-filter-category"
          label="Tip"
          options={["all", ...SUPPORT_CATEGORIES] as const}
          labels={{ all: "Toate", ...SUPPORT_CATEGORY_LABEL }}
          value={category}
          onChange={setCategory}
          count={(v) => matching({ category: v }).length}
        />
        <FilterSelect
          id="support-filter-status"
          label="Stare"
          options={["all", ...SUPPORT_STATUSES] as const}
          labels={{ all: "Toate", ...SUPPORT_STATUS_LABEL }}
          value={status}
          onChange={setStatus}
          count={(v) => matching({ status: v }).length}
        />
      </div>
      {shown.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          {tickets.length === 0 ? "Nicio sesizare primită." : "Nicio sesizare pentru filtrele alese."}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain border border-border-muted">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
              <tr className="text-left">
                {HEADERS.map((h) => (
                  <th key={h} scope="col" className="whitespace-nowrap p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr
                  key={t.id}
                  className={cn(
                    "border-b border-dashed border-border-muted align-middle transition-colors duration-150 hover:bg-surface-deep",
                    t.source === "demo" ? "shadow-[inset_3px_0_0_var(--color-warning)]" : "",
                  )}
                >
                  <td className="whitespace-nowrap p-3 font-mono text-xs">
                    <Link href={`/platform/support/${t.id}`} className="inline-flex items-center gap-2 text-primary hover:underline">
                      {t.unread && <span className="size-2 bg-primary" role="img" aria-label="Mesaj necitit" />}
                      {formatTicketNumber(t.number)}
                    </Link>
                  </td>
                  <td className="p-3">
                    <SourceBadge t={t} />
                  </td>
                  <td className="p-3 font-mono text-xs">{originOf(t)}</td>
                  <td className="p-3 font-mono text-xs">
                    {t.senderName}
                    {t.senderEmail && <span className="block text-[10px] text-muted-foreground">{t.senderEmail}</span>}
                  </td>
                  <td className="whitespace-nowrap p-3 font-mono text-xs">{SUPPORT_CATEGORY_LABEL[t.category]}</td>
                  <td className={cn("max-w-[24rem] p-3 text-sm", t.unread && "font-semibold")}>
                    <Link href={`/platform/support/${t.id}`} className="hover:underline">
                      {t.subject}
                    </Link>
                  </td>
                  <td className="p-3">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="whitespace-nowrap p-3 font-mono text-xs text-muted-foreground">{fmtSupportDate(t.createdAt)}</td>
                  <td className="whitespace-nowrap p-3 font-mono text-xs text-muted-foreground">{fmtSupportDate(t.lastMessageAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
