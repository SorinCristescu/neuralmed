"use client";

import * as React from "react";

import { listMedicines, type MedicineRow } from "@/features/platform/server/databases";
import { FilterSearch, FilterSelect } from "@/components/features/platform/TableFilters";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";

// Full nomenclator grid for the platform Databases plane: search + filter
// (app_status, active) + sortable columns + server pagination. Clicking a row
// opens a modal with the full medicine detail + official document links. All
// reads are tier1, non-PHI.

const PAGE_SIZE = 25;
type Sort = "name" | "dci" | "atc";
type Active = "all" | "active" | "inactive";
const ACTIVE_LABEL: Record<Active, string> = {
  all: "Active și inactive",
  active: "Doar active",
  inactive: "Doar inactive",
};
// "all" stands for no filter: a dropdown option cannot have an empty value.
const APP_STATUSES = ["all", "authorised", "suspended", "withdrawn"] as const;
type AppStatus = (typeof APP_STATUSES)[number];
const APP_STATUS_LABEL: Record<AppStatus, string> = {
  all: "Toate statusurile",
  authorised: "Autorizat",
  suspended: "Suspendat",
  withdrawn: "Retras",
};

const COLUMNS: { key: Sort | null; label: string }[] = [
  { key: "name", label: "Denumire" },
  { key: "dci", label: "DCI" },
  { key: null, label: "Formă" },
  { key: null, label: "Concentrație" },
  { key: "atc", label: "ATC" },
  { key: null, label: "Status" },
  { key: null, label: "Activ" },
];

const empty = { rows: [] as MedicineRow[], total: 0, page: 1, pageSize: PAGE_SIZE };

// Nomenclator symbol legend (in column order). A medicine carries a symbol
// when its column is non-empty; the modal shows the full meaning.
function presentSymbols(m: MedicineRow): { sym: string; desc: string }[] {
  return [
    {
      on: m.symBulina,
      sym: "•",
      desc: "Medicament autorizat prin procedură centralizată pentru care nu s-a emis decizia Comisiei Europene în limba română. Are drept de circulație în România după emiterea deciziei Comisiei Europene cu anexele în limba română.",
    },
    {
      on: m.symDiez,
      sym: "#",
      desc: "Medicament care poate fi menținut în circuitul terapeutic numai în anul 2026.",
    },
    {
      on: m.symStea,
      sym: "*",
      desc: "Medicament autorizat prin procedură centralizată în Uniunea Europeană pentru care, până la data editării Nomenclatorului, a fost deja emisă decizia Comisiei Europene cu anexele în limba română.",
    },
    {
      on: m.symTriunghi,
      sym: "▲",
      desc: "Medicament a cărui autorizație de punere pe piață este suspendată la recomandarea Agenției Europene a Medicamentului (EMA).",
    },
    {
      on: m.symDreptunghi,
      sym: "▭",
      desc: "Alte informații despre medicament.",
    },
  ]
    .filter((s) => s.on)
    .map(({ sym, desc }) => ({ sym, desc }));
}

export function MedicinesTable() {
  const [q, setQ] = React.useState("");
  const [appStatus, setAppStatus] = React.useState<AppStatus>("all");
  const [active, setActive] = React.useState<Active>("all");
  const [sort, setSort] = React.useState<Sort>("name");
  const [dir, setDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState(empty);
  const [loading, setLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<MedicineRow | null>(null);
  const seq = React.useRef(0);

  React.useEffect(() => {
    const mine = ++seq.current;
    const t = setTimeout(() => {
      setLoading(true);
      void listMedicines({
        q,
        appStatus: appStatus === "all" ? undefined : appStatus,
        active,
        sort,
        dir,
        page,
      })
        .then((r) => {
          if (mine !== seq.current) return;
          setData(r.ok ? r.data : empty);
        })
        .catch(() => {
          if (mine === seq.current) setData(empty);
        })
        .finally(() => {
          if (mine === seq.current) setLoading(false);
        });
    }, 200);
    return () => clearTimeout(t);
  }, [q, appStatus, active, sort, dir, page]);

  // Any filter/search/sort change resets to page 1.
  const onFilter = (fn: () => void) => {
    fn();
    setPage(1);
  };
  const toggleSort = (key: Sort) =>
    onFilter(() => {
      if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
      else {
        setSort(key);
        setDir("asc");
      }
    });

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Same filter row as Cereri demo; sorting stays on the column heads. */}
      <div className="grid shrink-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))_auto]">
        <FilterSearch
          id="medicines-search"
          placeholder="Denumire sau substanță…"
          value={q}
          onChange={(v) => onFilter(() => setQ(v))}
          className="sm:col-span-2 lg:col-span-1"
        />
        <FilterSelect
          id="medicines-status"
          label="Status de autorizare"
          options={APP_STATUSES}
          labels={APP_STATUS_LABEL}
          value={appStatus}
          onChange={(v) => onFilter(() => setAppStatus(v))}
        />
        <FilterSelect
          id="medicines-active"
          label="Activitate"
          options={["all", "active", "inactive"] as const}
          labels={ACTIVE_LABEL}
          value={active}
          onChange={(v) => onFilter(() => setActive(v))}
        />
        <span className="pb-2 font-mono text-xs text-muted-foreground lg:text-right">
          {loading ? "se încarcă…" : `${data.total} rezultate`}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 z-10 border-b bg-card">
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.label} className="px-3 py-2 font-medium">
                  {c.key ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key!)}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      {c.label}
                      {sort === c.key ? (dir === "asc" ? "↑" : "↓") : ""}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-muted-foreground">
                  {loading ? "se încarcă…" : "Niciun medicament."}
                </td>
              </tr>
            ) : (
              data.rows.map((m) => (
                <tr
                  key={m.cimCode}
                  onClick={() => setSelected(m)}
                  className="group cursor-pointer border-b last:border-0 hover:bg-primary"
                >
                  <td className="px-3 py-2 font-medium group-hover:text-white">{m.commercialName}</td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">{m.dci ?? "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">{m.pharmForm ?? "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">{m.concentration ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground group-hover:text-white">{m.atcCode ?? "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">{m.appStatus ?? "—"}</td>
                  <td className="px-3 py-2 group-hover:text-white">{m.active ? "✓" : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex shrink-0 items-center gap-3 font-mono text-xs text-muted-foreground">
        <button
          type="button"
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          disabled={data.page <= 1}
          className="border px-2 py-1 uppercase tracking-[0.04em] disabled:opacity-40"
        >
          ‹ Înapoi
        </button>
        <span>
          Pagina {data.page} din {totalPages}
        </span>
        <button
          type="button"
          onClick={() => setPage((p) => p + 1)}
          disabled={data.page >= totalPages}
          className="border px-2 py-1 uppercase tracking-[0.04em] disabled:opacity-40"
        >
          Înainte ›
        </button>
      </div>

      <NMDialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <NMDialogContent>
          {selected && (
            <>
              <NMDialogHeader>
                <NMDialogTitle>{selected.commercialName}</NMDialogTitle>
                <NMDialogDescription>
                  {[selected.dci, selected.concentration, selected.pharmForm]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </NMDialogDescription>
              </NMDialogHeader>

              <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 text-sm">
                {(
                  [
                    ["Cod CIM", selected.cimCode, true],
                    ["DCI", selected.dci ?? "—", false],
                    ["ATC", selected.atcCode ?? "—", true],
                    ["Formă", selected.pharmForm ?? "—", false],
                    ["Concentrație", selected.concentration ?? "—", false],
                    ["Prescripție", selected.prescription ?? "—", false],
                    ["Acțiune terapeutică", selected.therapeuticAction ?? "—", false],
                    ["Producător", selected.producer ?? "—", false],
                    ["Deținător APP", selected.mah ?? "—", false],
                    ["Nr. APP", selected.appNumber ?? "—", false],
                    ["Ambalaj", selected.pkg ?? "—", false],
                    ["Volum ambalaj", selected.packageVolume ?? "—", false],
                    ["Valabilitate", selected.packageValidity ?? "—", false],
                    ["Tip înregistrare", selected.regType ?? "—", false],
                    ["Status", selected.appStatus ?? "—", false],
                    ["Activ", selected.active ? "Da" : "Nu", false],
                  ] as [string, string, boolean][]
                ).map(([label, value, mono]) => (
                  <React.Fragment key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className={mono ? "font-mono" : undefined}>{value}</dd>
                  </React.Fragment>
                ))}
              </dl>

              {presentSymbols(selected).length > 0 && (
                <div className="grid gap-1 border-t pt-3">
                  <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
                    Simboluri
                  </p>
                  <ul className="grid gap-1.5 text-sm">
                    {presentSymbols(selected).map((s) => (
                      <li key={s.sym} className="flex gap-2">
                        <span className="font-medium">{s.sym}</span>
                        <span className="text-muted-foreground">{s.desc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid gap-2 border-t pt-3">
                <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
                  Documente oficiale ANMDMR
                </p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                  {(
                    [
                      ["RCP (rezumatul caracteristicilor)", selected.rcpUrl],
                      ["Prospect", selected.prospectUrl],
                      ["Ambalaj", selected.ambalajUrl],
                    ] as [string, string | null][]
                  ).map(([label, href]) =>
                    href ? (
                      <a
                        key={label}
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2 hover:text-foreground"
                      >
                        {label} (PDF)
                      </a>
                    ) : (
                      <span key={label} className="text-muted-foreground">
                        {label}: indisponibil
                      </span>
                    ),
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Platforma nu verifică interacțiuni între medicamente.
                </p>
              </div>
            </>
          )}
        </NMDialogContent>
      </NMDialog>
    </div>
  );
}
