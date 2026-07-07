"use client";

import * as React from "react";

import { searchIcd10, type Icd10Hit } from "@/features/forms/server/icd10";
import { reviewIcd10 } from "@/features/scribe/server/actions";
import type { Icd10Selection } from "@/lib/ai/extraction/extract";
import type { ReviewFieldEntry } from "@/features/scribe/server/review";
import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// ICD-10 selection (TASK-041, FR-013): the combobox is backed EXCLUSIVELY
// by icd10.search over the imported nomenclature — free text cannot be
// committed, and the server re-validates every code against
// tier1.icd10_codes before persisting. The AI's proposed search terms are
// starting points, never values.

export function Icd10Combobox({
  visitId,
  fieldKey,
  entry,
  readOnly,
  onEntryChange,
}: {
  visitId: string;
  fieldKey: string;
  entry: ReviewFieldEntry;
  readOnly: boolean;
  onEntryChange: (entry: ReviewFieldEntry) => void;
}) {
  const aiTerms: string[] =
    Array.isArray(entry.value) && typeof entry.value[0] === "string"
      ? (entry.value as string[])
      : [];
  const committed: Icd10Selection[] =
    Array.isArray(entry.value) &&
    entry.value.length > 0 &&
    typeof entry.value[0] === "object" &&
    entry.value[0] !== null &&
    "code" in (entry.value[0] as object)
      ? (entry.value as Icd10Selection[])
      : [];

  const [selection, setSelection] = React.useState<Icd10Selection[]>(committed);
  const [query, setQuery] = React.useState("");
  const [hits, setHits] = React.useState<Icd10Hit[]>([]);
  const [activeHit, setActiveHit] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const searchSeq = React.useRef(0);

  // Debounced nomenclature search; out-of-order responses are dropped and
  // short queries render no list (stale hits are gated at render, so the
  // effect never needs a synchronous setState).
  React.useEffect(() => {
    const q = query.trim();
    const seq = ++searchSeq.current;
    if (q.length < 2) return;
    const t = setTimeout(() => {
      void searchIcd10({ q })
        .then((result) => {
          if (seq !== searchSeq.current) return;
          setHits(result.ok ? result.data.hits : []);
          setActiveHit(0);
        })
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);
  const visibleHits = query.trim().length >= 2 ? hits : [];

  const pick = (hit: Icd10Hit) => {
    setSelection((prev) =>
      prev.some((s) => s.code === hit.code)
        ? prev
        : [...prev, { code: hit.code, name: hit.labelRo }],
    );
    setQuery("");
    setHits([]);
  };

  const save = async () => {
    if (selection.length === 0) {
      notify.error("Alegeți cel puțin un diagnostic din nomenclator.");
      return;
    }
    setSaving(true);
    try {
      const result = await reviewIcd10({
        visitId,
        fieldKey,
        codes: selection.map((s) => s.code),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      onEntryChange(result.data.entry);
      notify.success("Diagnosticul a fost salvat.");
    } catch {
      notify.error("Selecția nu a fost salvată — reîncercați.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="grid gap-2"
      onKeyDown={(e) => {
        // The combobox owns its keys; list-level shortcuts stay out.
        e.stopPropagation();
      }}
    >
      {aiTerms.length > 0 && committed.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Termeni propuși de AI (căutați-i mai jos):{" "}
          {aiTerms.map((term) => (
            <button
              key={term}
              type="button"
              className="mr-1 underline underline-offset-2 hover:text-foreground"
              onClick={() => setQuery(term)}
              disabled={readOnly}
            >
              {term}
            </button>
          ))}
        </p>
      )}

      {selection.length > 0 && (
        <ul className="grid gap-1">
          {selection.map((s) => (
            <li
              key={s.code}
              className="flex items-center justify-between gap-2 border border-border-muted bg-surface-card px-3 py-2"
            >
              <span className="text-sm text-foreground">
                <span className="font-mono font-medium">{s.code}</span> —{" "}
                {s.name}
              </span>
              {!readOnly && (
                <NMButton
                  size="sm"
                  variant="ghost"
                  aria-label={`Elimină ${s.code}`}
                  onClick={() =>
                    setSelection((prev) =>
                      prev.filter((x) => x.code !== s.code),
                    )
                  }
                >
                  ×
                </NMButton>
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        <>
          <div className="relative">
            <NMInput
              aria-label="Căutare ICD-10"
              placeholder="Căutați în nomenclatorul ICD-10 (cod sau denumire)…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActiveHit((i) => Math.min(i + 1, visibleHits.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActiveHit((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (visibleHits[activeHit]) pick(visibleHits[activeHit]);
                } else if (e.key === "Escape") {
                  setQuery("");
                  setHits([]);
                }
              }}
              role="combobox"
              aria-expanded={visibleHits.length > 0}
              aria-autocomplete="list"
            />
            {visibleHits.length > 0 && (
              <ul
                role="listbox"
                className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto border border-border bg-background shadow-sm"
              >
                {visibleHits.map((hit, i) => (
                  <li key={hit.code} role="option" aria-selected={i === activeHit}>
                    <button
                      type="button"
                      className={cn(
                        "flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm hover:bg-surface-card",
                        i === activeHit && "bg-surface-card",
                      )}
                      onMouseEnter={() => setActiveHit(i)}
                      onClick={() => pick(hit)}
                    >
                      <span className="shrink-0 font-mono font-medium">
                        {hit.code}
                      </span>
                      <span className="text-muted-foreground">{hit.labelRo}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <NMButton
            size="sm"
            className="justify-self-start"
            disabled={saving || selection.length === 0}
            onClick={() => void save()}
          >
            {saving ? "Se salvează…" : "Salvează diagnosticul"}
          </NMButton>
        </>
      )}
    </div>
  );
}
