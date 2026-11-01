"use client";

import * as React from "react";

import { searchIcd10, type Icd10Hit } from "@/features/forms/server/icd10";
import type { Icd10Selection } from "@/lib/ai/extraction/extract";
import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

// ICD-10 nomenclature picker (TASK-041, FR-013), controlled: the selection is
// owned by the caller. Backed EXCLUSIVELY by icd10.search, so free text cannot
// be committed — and the server re-validates every code against
// tier1.icd10_codes before persisting. Used by the AI review (Icd10Combobox,
// which adds its own save) and by the manual note form.

export function Icd10Picker({
  value,
  onChange,
  readOnly = false,
  suggestions = [],
  id,
}: {
  value: Icd10Selection[];
  onChange: (next: Icd10Selection[]) => void;
  readOnly?: boolean;
  /** Search terms offered as one-click queries (the AI's proposals). */
  suggestions?: string[];
  id?: string;
}) {
  const [query, setQuery] = React.useState("");
  const [hits, setHits] = React.useState<Icd10Hit[]>([]);
  const [activeHit, setActiveHit] = React.useState(0);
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
    if (!value.some((s) => s.code === hit.code)) {
      onChange([...value, { code: hit.code, name: hit.labelRo }]);
    }
    setQuery("");
    setHits([]);
  };

  return (
    <div
      className="grid gap-2"
      onKeyDown={(e) => {
        // The combobox owns its keys; list-level shortcuts stay out.
        e.stopPropagation();
      }}
    >
      {suggestions.length > 0 && value.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Termeni propuși de AI (căutați-i mai jos):{" "}
          {suggestions.map((term) => (
            <Hint key={term} text="Căutați acest termen în ICD-10">
              <button
                type="button"
                className="mr-1 underline underline-offset-2 hover:text-foreground"
                onClick={() => setQuery(term)}
                disabled={readOnly}
              >
                {term}
              </button>
            </Hint>
          ))}
        </p>
      )}

      {value.length > 0 && (
        <ul className="grid gap-1">
          {value.map((s) => (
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
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Elimină ${s.code}`}
                  hint="Scoateți diagnosticul din listă"
                  onClick={() => onChange(value.filter((x) => x.code !== s.code))}
                >
                  ×
                </NMButton>
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        <div className="relative">
          <NMInput
            id={id}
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
      )}
    </div>
  );
}
