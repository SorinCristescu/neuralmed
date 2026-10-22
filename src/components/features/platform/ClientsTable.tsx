"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { ServiceSwitch } from "@/components/features/platform/ServiceSwitch";
import { FilterSearch, FilterSelect } from "@/components/features/platform/TableFilters";
import { Badge } from "@/components/ui/badge";
import type { ClientRow } from "@/features/platform/server/clients";
import type { ServiceSwitches } from "@/features/platform/serviceSwitchesShape";
import { ONBOARDING_STATES, STEP_LABELS, type OnboardingState } from "@/features/onboarding/steps";

// Platform → Clienți: the real cabinets, filtered in the browser (the list is
// small). Same filter row as Cereri demo; only the rows scroll, under a
// sticky header.
//
// Voce / WhatsApp (0103): per-client switches for what the cabinet may use
// through Twilio. The «Demo» row above the clients is the demo deployment
// (one shared number for every demo cabinet); it ignores the filters.

const HEADERS = ["Status", "Nume", "Contact", "Oraș", "Membri", "Voce", "WhatsApp"];
const CENTERED = new Set(["Voce", "WhatsApp"]);

type Sort = "newest" | "oldest" | "name";
const SORT_LABEL: Record<Sort, string> = {
  newest: "Cele mai noi",
  oldest: "Cele mai vechi",
  name: "Nume (A–Z)",
};
const SORTERS: Record<Sort, (a: ClientRow, b: ClientRow) => number> = {
  newest: (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  oldest: (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  name: (a, b) => a.name.localeCompare(b.name, "ro"),
};

// Case- and diacritic-insensitive, so "brasov" finds "Brașov".
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const statusLabel = (state: string) => STEP_LABELS[state as OnboardingState] ?? state;

export function ClientsTable({
  clients,
  demo,
  canEditServices,
}: {
  clients: ClientRow[];
  demo: ServiceSwitches;
  canEditServices: boolean;
}) {
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState<"all" | OnboardingState>("all");
  const [sort, setSort] = React.useState<Sort>("newest");

  if (clients.length === 0) {
    return (
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Niciun client încă.
      </p>
    );
  }

  const needle = fold(query.trim());
  const matchQuery = (c: ClientRow) =>
    !needle ||
    [c.name, c.specialty, c.contactEmail, c.contactPhone, c.city, c.county]
      .filter((f): f is string => !!f)
      .some((f) => fold(f).includes(needle));
  const matching = (s: typeof status) =>
    clients.filter((c) => matchQuery(c) && (s === "all" || c.onboardingState === s));
  const shown = matching(status).sort(SORTERS[sort]);

  return (
    <>
      <div className="grid shrink-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))]">
        <FilterSearch
          id="clients-search"
          placeholder="Nume, specialitate, contact sau oraș…"
          value={query}
          onChange={setQuery}
          className="sm:col-span-2 lg:col-span-1"
        />
        <FilterSelect
          id="clients-status"
          label="Status"
          options={["all", ...ONBOARDING_STATES] as const}
          labels={{ all: "Toate", ...STEP_LABELS }}
          value={status}
          onChange={setStatus}
          count={(s) => matching(s).length}
        />
        <FilterSelect
          id="clients-sort"
          label="Sortare"
          options={["newest", "oldest", "name"] as const}
          labels={SORT_LABEL}
          value={sort}
          onChange={setSort}
        />
      </div>

      {shown.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Niciun client pentru filtrele alese.
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain border border-border-muted">
          <table className="w-full border-collapse">
            {/* Bottom rule as an inset shadow: with border-collapse, a <tr>
                border scrolls away with the body. */}
            <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
              <tr className="text-left">
                {HEADERS.map((h) => (
                  <th
                    key={h}
                    scope="col"
                    className={`whitespace-nowrap p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground ${h === "Membri" ? "text-right" : ""} ${CENTERED.has(h) ? "text-center" : ""}`}
                  >
                    {h}
                  </th>
                ))}
                <th scope="col" className="w-10 p-3">
                  <span className="sr-only">Detalii</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-border-muted bg-muted/40">
                <td className="p-3">
                  <Badge variant="secondary">Demo</Badge>
                </td>
                <td className="p-3 text-sm font-medium">
                  Cabinetul demo
                  <span className="block text-xs font-normal text-muted-foreground">
                    demo.neuralmed.io · toate cabinetele demo
                  </span>
                </td>
                <td className="p-3 text-sm text-muted-foreground">—</td>
                <td className="p-3 text-sm text-muted-foreground">—</td>
                <td className="p-3 text-right text-sm text-muted-foreground">—</td>
                <td className="p-3 text-center">
                  <ServiceSwitch target="demo" service="voice" initial={demo.voice} canEdit={canEditServices} name="Cabinetul demo" />
                </td>
                <td className="p-3 text-center">
                  <ServiceSwitch target="demo" service="whatsapp" initial={demo.whatsapp} canEdit={canEditServices} name="Cabinetul demo" />
                </td>
                <td className="p-3" />
              </tr>
              {shown.map((c) => (
                <tr key={c.id} className="border-b border-dashed border-border-muted">
                  <td className="p-3">
                    <Badge variant={c.onboardingState === "active" ? "default" : "secondary"}>
                      {statusLabel(c.onboardingState)}
                    </Badge>
                  </td>
                  <td className="p-3 text-sm font-medium">
                    {c.name}
                    <span className="block text-xs font-normal text-muted-foreground">{c.specialty}</span>
                  </td>
                  <td className="p-3 text-sm text-muted-foreground">{c.contactEmail || c.contactPhone || "—"}</td>
                  <td className="p-3 text-sm text-muted-foreground">
                    {[c.city, c.county].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="p-3 text-right text-sm tabular-nums">{c.memberCount}</td>
                  <td className="p-3 text-center">
                    <ServiceSwitch target={c.id} service="voice" initial={c.voiceEnabled} canEdit={canEditServices} name={c.name} />
                  </td>
                  <td className="p-3 text-center">
                    <ServiceSwitch target={c.id} service="whatsapp" initial={c.whatsappEnabled} canEdit={canEditServices} name={c.name} />
                  </td>
                  <td className="p-3">
                    <Link
                      href={`/platform/clients/${c.id}`}
                      aria-label={`Detalii ${c.name}`}
                      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <ArrowUpRight className="size-4" aria-hidden />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
