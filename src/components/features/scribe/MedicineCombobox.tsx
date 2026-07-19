"use client";

import * as React from "react";

import {
  searchMedicines,
  type MedicinesSearchMeta,
} from "@/features/medicines/server/search";
import {
  groupByDci,
  type MedicineGroup,
  type MedicineHit,
} from "@/features/medicines/search-grouping";
import { NMInput } from "@/components/nm/input";
import { cn } from "@/lib/utils";

// Medicines picker (brief §6, §7.1-7.2): backed EXCLUSIVELY by
// medicines.search over the nomenclator — a selection carries a real
// cim_code, so free text can never become a bound medicine. Results are
// grouped by DCI + concentration + form at display; the exact cim_code is
// resolved at selection and never lost. Attribution (source + last sync) is
// always shown (§2.6). Same interaction model as Icd10Combobox.

export type MedicineSelection = {
  cimCode: string;
  drug: string; // commercial name (the stored, canonical drug label)
};

export function MedicineCombobox({
  onPick,
  seedQuery,
  placeholder = "Căutați în nomenclator (denumire sau substanță)…",
}: {
  onPick: (selection: MedicineSelection) => void;
  seedQuery?: string;
  placeholder?: string;
}) {
  const [query, setQuery] = React.useState(seedQuery ?? "");
  const [groups, setGroups] = React.useState<MedicineGroup[]>([]);
  const [meta, setMeta] = React.useState<MedicinesSearchMeta | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const searchSeq = React.useRef(0);

  React.useEffect(() => {
    const q = query.trim();
    const seq = ++searchSeq.current;
    // The short-query clear rides the same timer (immediate) — a synchronous
    // setState inside an effect trips the cascading-render lint rule.
    const t = setTimeout(() => {
      if (q.length < 2) {
        if (seq === searchSeq.current) setGroups([]);
        return;
      }
      void searchMedicines({ q })
        .then((result) => {
          if (seq !== searchSeq.current) return;
          if (result.ok) {
            setGroups(groupByDci(result.data.hits));
            setMeta(result.data.meta);
          } else {
            setGroups([]);
          }
        })
        .catch(() => undefined);
    }, q.length < 2 ? 0 : 250);
    return () => clearTimeout(t);
  }, [query]);

  const visible = query.trim().length >= 2 ? groups : [];

  const pickHit = (hit: MedicineHit) => {
    onPick({ cimCode: hit.cimCode, drug: hit.commercialName });
    setQuery("");
    setGroups([]);
    setExpanded(null);
  };

  return (
    <div className="grid gap-1" onKeyDown={(e) => e.stopPropagation()}>
      <NMInput
        aria-label="Căutare medicament"
        placeholder={placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        role="combobox"
        aria-expanded={visible.length > 0}
        aria-autocomplete="list"
      />
      {visible.length > 0 && (
        <ul
          role="listbox"
          className="max-h-64 overflow-y-auto border border-border bg-background shadow-sm"
        >
          {visible.map((g) => {
            const single = g.items.length === 1;
            const isOpen = expanded === g.key;
            return (
              <li key={g.key} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="flex w-full items-baseline justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-surface-card"
                  onClick={() =>
                    single ? pickHit(g.items[0]) : setExpanded(isOpen ? null : g.key)
                  }
                >
                  <span className="text-foreground">{g.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {single ? g.items[0].commercialName : `${g.items.length} produse`}
                  </span>
                </button>
                {!single && isOpen && (
                  <ul className="border-t border-border-muted bg-surface-card">
                    {g.items.map((hit) => (
                      <li key={hit.cimCode}>
                        <button
                          type="button"
                          className={cn(
                            "flex w-full items-baseline justify-between gap-2 px-5 py-1.5 text-left text-sm hover:bg-background",
                          )}
                          onClick={() => pickHit(hit)}
                        >
                          <span className="text-foreground">{hit.commercialName}</span>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {hit.cimCode}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {meta && (
        <p className="text-[11px] text-muted-foreground">
          Nomenclator ANMDMR
          {meta.lastSyncAt
            ? ` · sincronizat ${new Date(meta.lastSyncAt).toLocaleDateString("ro-RO")}`
            : " · nesincronizat"}
        </p>
      )}
    </div>
  );
}
