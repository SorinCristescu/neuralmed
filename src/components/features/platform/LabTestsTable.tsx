"use client";

import * as React from "react";

import { listLabTests, type LabTestRow } from "@/features/platform/server/databases";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";

// Lab-test catalogue grid (Synevo/MedLife): search + filter (source, category)
// + sortable columns + server pagination. Row click opens a detail modal. All
// reads are tier1, non-PHI.

const PAGE_SIZE = 25;
type Sort = "name" | "price" | "category";

const COLUMNS: { key: Sort | null; label: string }[] = [
  { key: "name", label: "Denumire" },
  { key: "category", label: "Categorie" },
  { key: null, label: "Sursă" },
  { key: "price", label: "Preț" },
];

const empty = {
  rows: [] as LabTestRow[],
  total: 0,
  page: 1,
  pageSize: PAGE_SIZE,
  categories: [] as string[],
  sources: [] as string[],
};

const lei = (cents: number | null) =>
  cents == null ? "—" : `${(cents / 100).toFixed(2)} lei`;
const prettyCat = (c: string | null) => (c ? c.replace(/-/g, " ") : "—");

export function LabTestsTable() {
  const [q, setQ] = React.useState("");
  const [source, setSource] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("name");
  const [dir, setDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState(empty);
  const [loading, setLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<LabTestRow | null>(null);
  const seq = React.useRef(0);

  React.useEffect(() => {
    const mine = ++seq.current;
    const t = setTimeout(() => {
      setLoading(true);
      void listLabTests({
        q,
        source: source || undefined,
        category: category || undefined,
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
  }, [q, source, category, sort, dir, page]);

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
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => onFilter(() => setQ(e.target.value))}
          placeholder="Caută analiză…"
          aria-label="Caută analiză"
          className="h-9 w-full max-w-xs rounded-md border border-input bg-transparent px-3 text-sm"
        />
        {data.sources.length > 1 && (
          <select
            value={source}
            aria-label="Filtrează după sursă"
            onChange={(e) => onFilter(() => setSource(e.target.value))}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Toate sursele</option>
            {data.sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
        <select
          value={category}
          aria-label="Filtrează după categorie"
          onChange={(e) => onFilter(() => setCategory(e.target.value))}
          className="h-9 max-w-[16rem] rounded-md border border-input bg-transparent px-2 text-sm"
        >
          <option value="">Toate categoriile</option>
          {data.categories.map((c) => (
            <option key={c} value={c}>
              {prettyCat(c)}
            </option>
          ))}
        </select>
        <span className="ml-auto font-mono text-xs text-muted-foreground">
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
                  {loading ? "se încarcă…" : "Nicio analiză."}
                </td>
              </tr>
            ) : (
              data.rows.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => setSelected(t)}
                  className="group cursor-pointer border-b last:border-0 hover:bg-primary"
                >
                  <td className="px-3 py-2 font-medium group-hover:text-white">{t.name}</td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">{prettyCat(t.category)}</td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">{t.source}</td>
                  <td className="px-3 py-2 tabular-nums group-hover:text-white">{lei(t.priceCents)}</td>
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
        <NMDialogContent className="max-w-lg">
          {selected && (
            <>
              <NMDialogHeader>
                <NMDialogTitle>{selected.name}</NMDialogTitle>
                <NMDialogDescription>{prettyCat(selected.category)}</NMDialogDescription>
              </NMDialogHeader>
              <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Sursă</dt>
                <dd>{selected.source}</dd>
                <dt className="text-muted-foreground">Categorie</dt>
                <dd>{prettyCat(selected.category)}</dd>
                {selected.subcategory && (
                  <>
                    <dt className="text-muted-foreground">Subcategorie</dt>
                    <dd>{prettyCat(selected.subcategory)}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Preț</dt>
                <dd className="tabular-nums">{lei(selected.priceCents)}</dd>
              </dl>
              {selected.description && (
                <p className="border-t pt-3 text-sm text-muted-foreground">{selected.description}</p>
              )}
              <a
                href={selected.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-sm underline underline-offset-2 hover:text-foreground"
              >
                Vezi pe {selected.source} →
              </a>
            </>
          )}
        </NMDialogContent>
      </NMDialog>
    </div>
  );
}
