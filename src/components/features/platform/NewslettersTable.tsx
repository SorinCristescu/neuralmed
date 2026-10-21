"use client";

import * as React from "react";

import type { NewsletterRow } from "@/features/platform/server/databases";
import { NewsletterActiveSwitch } from "@/components/features/platform/NewsletterActiveSwitch";
import { FilterSearch, FilterSelect } from "@/components/features/platform/TableFilters";

// Baze de date → Newslettere (superAdmin): the addresses collected by the
// newsletter form on /contact. Same filter row as Cereri demo (search by
// e-mail, state, language, sort); only the rows scroll. The last column's
// switch deactivates (or reactivates) an address by hand.

const SOURCE_LABEL: Record<string, string> = { contact: "Pagina Contact" };

const LANGS = ["ro", "en"] as const;
type Lang = (typeof LANGS)[number];
const LANG_LABEL: Record<Lang, string> = { ro: "Română", en: "Engleză" };

type State = "all" | "active" | "unsubscribed";
const STATE_LABEL: Record<State, string> = { all: "Toate", active: "Activ", unsubscribed: "Dezabonat" };

type Sort = "newest" | "oldest" | "email";
const SORT_LABEL: Record<Sort, string> = {
  newest: "Cele mai noi",
  oldest: "Cele mai vechi",
  email: "E-mail A–Z",
};
const SORTERS: Record<Sort, (a: NewsletterRow, b: NewsletterRow) => number> = {
  newest: (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  oldest: (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  email: (a, b) => a.email.localeCompare(b.email),
};

const HEADERS = ["E-mail", "Limbă", "Sursă", "Înscris la", "Stare", "Activ"];

const fmt = (d: Date) =>
  d.toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

export function NewslettersTable({ rows }: { rows: NewsletterRow[] }) {
  const [query, setQuery] = React.useState("");
  const [state, setState] = React.useState<State>("all");
  const [lang, setLang] = React.useState<"all" | Lang>("all");
  const [sort, setSort] = React.useState<Sort>("newest");

  const active = rows.filter((r) => !r.unsubscribedAt).length;
  const needle = query.trim().toLowerCase();
  const matchState = (r: NewsletterRow, s: State) =>
    s === "all" || (s === "active" ? !r.unsubscribedAt : !!r.unsubscribedAt);
  // Each dropdown counts with its own option swapped in.
  const matching = (f: { state?: State; lang?: "all" | Lang }) =>
    rows.filter(
      (r) =>
        (!needle || r.email.includes(needle)) &&
        matchState(r, f.state ?? state) &&
        ((f.lang ?? lang) === "all" || r.lang === (f.lang ?? lang)),
    );
  const shown = matching({}).sort(SORTERS[sort]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <p className="shrink-0 font-mono text-xs text-muted-foreground">
        {rows.length === 0
          ? "Nicio adresă încă."
          : `${rows.length} ${rows.length === 1 ? "adresă" : "adrese"} · ${active} ${active === 1 ? "activă" : "active"}`}
      </p>
      {rows.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Adresele trimise prin formularul de newsletter de pe pagina Contact apar aici.
        </p>
      ) : (
        <>
          <div className="grid shrink-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
            <FilterSearch
              id="newsletter-search"
              placeholder="E-mail…"
              value={query}
              onChange={setQuery}
              className="sm:col-span-2 lg:col-span-1"
            />
            <FilterSelect
              id="newsletter-state"
              label="Stare"
              options={["all", "active", "unsubscribed"] as const}
              labels={STATE_LABEL}
              value={state}
              onChange={setState}
              count={(s) => matching({ state: s }).length}
            />
            <FilterSelect
              id="newsletter-lang"
              label="Limbă"
              options={["all", ...LANGS] as const}
              labels={{ all: "Toate", ...LANG_LABEL }}
              value={lang}
              onChange={setLang}
              count={(l) => matching({ lang: l }).length}
            />
            <FilterSelect
              id="newsletter-sort"
              label="Sortare"
              options={["newest", "oldest", "email"] as const}
              labels={SORT_LABEL}
              value={sort}
              onChange={setSort}
            />
          </div>

          {shown.length === 0 ? (
            <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
              Nicio adresă pentru filtrele alese.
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
                        className="p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className="border-b border-dashed border-border-muted">
                      <td className="p-3 font-mono text-sm">{r.email}</td>
                      <td className="p-3 font-mono text-xs text-muted-foreground">
                        {LANG_LABEL[r.lang as Lang] ?? r.lang}
                      </td>
                      <td className="p-3 font-mono text-xs text-muted-foreground">
                        {SOURCE_LABEL[r.source] ?? r.source}
                      </td>
                      <td className="p-3 font-mono text-xs text-muted-foreground">{fmt(r.createdAt)}</td>
                      <td className="p-3 font-mono text-xs">
                        {r.unsubscribedAt ? (
                          <span className="text-faint">Dezabonat {fmt(r.unsubscribedAt)}</span>
                        ) : (
                          "Activ"
                        )}
                      </td>
                      <td className="p-3">
                        <NewsletterActiveSwitch id={r.id} email={r.email} active={!r.unsubscribedAt} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
