"use client";

import * as React from "react";
import { Check, X } from "lucide-react";

import { NMInput } from "@/components/nm/input";
import {
  searchTerminology,
  type TerminologyHit,
} from "@/features/forms/server/terminology";
import { FREE_TEXT_PREFIX, type FormSurface } from "@/features/forms/safety-types";
import { cn } from "@/lib/utils";

// Catalogue-bound multi-select over tier1.terminology_item (migration 0059).
//
// This is what a `safetyType: "allergy"` field renders as, on BOTH the patient
// and the cabinet surface — the same component, the same codes, a different
// label. That is the §4.2 contract made concrete: the patient sees
// "Penicilină și antibiotice înrudite", the physician sees "Alergie la
// peniciline", and the STORED VALUE IS THE CODE.
//
// ⚠️ The stored value is an array of CODES, never labels. A label is a
// rendering; a code is identity. Storing the label would make the record
// unusable for the safety check the allergen list exists for.
//
// The "other, specify" hatch (§4.4) is deliberately visible and deliberately
// marked: an uncoded entry must never look like a coded one. It is prefixed
// with `free:` so the server can tell them apart and log it to
// tier1.terminology_uncoded rather than silently accepting it as a code.

type Props = {
  id: string;
  /**
   * Which controlled list to search. The SERVER already accepts all seven
   * (forms/server/terminology.ts:22-30) — only this prop was narrowed, back
   * when `allergy` was the sole catalogue-bound safety type. Widened in W10 so
   * the portal can declare conditions, procedures and risk factors from the
   * same component rather than growing a second picker that would drift.
   */
  terminology:
    | "allergen"
    | "allergy_reaction"
    | "condition"
    | "family_condition"
    | "risk_factor"
    | "immunisation"
    | "procedure";
  surface: FormSurface;
  value: string[];
  onChange: (next: string[]) => void;
  onBlur?: () => void;
  disabled?: boolean;
  practiceId?: string;
  allowFreeText?: boolean;
};

export function TerminologyPicker({
  id,
  terminology,
  surface,
  value,
  onChange,
  onBlur,
  disabled,
  practiceId,
  allowFreeText = true,
}: Props) {
  const [query, setQuery] = React.useState("");
  const [hits, setHits] = React.useState<TerminologyHit[]>([]);
  const [labels, setLabels] = React.useState<Record<string, string>>({});
  const seq = React.useRef(0);

  const selected = React.useMemo(() => new Set(value), [value]);

  // Debounced search with an out-of-order-response guard — the same shape the
  // ICD-10 and medicine comboboxes use.
  React.useEffect(() => {
    const mine = ++seq.current;
    const handle = setTimeout(async () => {
      const res = await searchTerminology({
        terminology,
        q: query,
        audience: surface === "patient" ? "patient" : "clinical",
        practiceId,
        limit: 30,
      });
      if (mine !== seq.current) return;
      if (res.ok) {
        setHits(res.hits);
        setLabels((prev) => {
          const next = { ...prev };
          for (const h of res.hits) next[h.code] = h.label;
          return next;
        });
      }
    }, 200);
    return () => clearTimeout(handle);
  }, [query, terminology, surface, practiceId]);

  const toggle = (code: string) => {
    onChange(selected.has(code) ? value.filter((c) => c !== code) : [...value, code]);
    onBlur?.();
  };

  const addFreeText = () => {
    const raw = query.trim();
    if (!raw) return;
    const entry = `${FREE_TEXT_PREFIX}${raw}`;
    if (!selected.has(entry)) onChange([...value, entry]);
    setQuery("");
    onBlur?.();
  };

  const display = (code: string) =>
    code.startsWith(FREE_TEXT_PREFIX) ? code.slice(FREE_TEXT_PREFIX.length) : (labels[code] ?? code);

  const exactMatch = hits.some(
    (h) => h.label.toLowerCase() === query.trim().toLowerCase(),
  );

  return (
    <div className="grid gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selecții">
          {value.map((code) => {
            const isFree = code.startsWith(FREE_TEXT_PREFIX);
            return (
              <li key={code}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => toggle(code)}
                  className={cn(
                    "inline-flex items-center gap-1 border px-2 py-1 font-mono text-[11px]",
                    isFree
                      ? "border-dashed border-border text-muted-foreground"
                      : "border-border bg-card",
                  )}
                >
                  {display(code)}
                  {/* An uncoded entry must never look coded. */}
                  {isFree && <span className="text-faint">(necodificat)</span>}
                  <X aria-hidden className="size-3" />
                  <span className="sr-only">Elimină {display(code)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <NMInput
        id={id}
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-autocomplete="list"
        value={query}
        disabled={disabled}
        placeholder="Căutați în listă…"
        onChange={(e) => setQuery(e.target.value)}
        onBlur={onBlur}
      />

      {hits.length > 0 && (
        <ul role="listbox" className="max-h-56 overflow-y-auto border border-border">
          {hits.map((h) => (
            <li key={h.code} role="option" aria-selected={selected.has(h.code)}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => toggle(h.code)}
                className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <span>
                  {h.label}
                  {h.practiceLocal && (
                    <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">
                      (listă proprie)
                    </span>
                  )}
                </span>
                {selected.has(h.code) && <Check aria-hidden className="size-4 shrink-0" />}
              </button>
            </li>
          ))}
        </ul>
      )}

      {allowFreeText && query.trim().length > 1 && !exactMatch && (
        <button
          type="button"
          disabled={disabled}
          onClick={addFreeText}
          className="justify-self-start border border-dashed border-border px-2 py-1 text-left font-mono text-[11px] text-muted-foreground"
        >
          Adaugă „{query.trim()}” ca text liber (necodificat)
        </button>
      )}
    </div>
  );
}
