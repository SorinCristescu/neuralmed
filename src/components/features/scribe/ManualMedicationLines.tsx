"use client";

import * as React from "react";

import type { MedicationLine } from "@/lib/ai/extraction/extract";
import { LineEditor } from "@/components/features/scribe/MedicationLines";
import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";

// Medication lines for the manual note: the same line editor as the AI review
// (nomenclator search + dose / frequency / duration), without the per-line
// confirm step — the physician writes every line themselves, so saving the
// note is the confirmation. Controlled: the caller owns the lines.

const EMPTY_LINE: MedicationLine = {
  drug: "",
  dose: null,
  frequency: null,
  duration: null,
  cimCode: null,
};

export function ManualMedicationLines({
  value,
  onChange,
  disabled = false,
}: {
  value: MedicationLine[];
  onChange: (next: MedicationLine[]) => void;
  disabled?: boolean;
}) {
  // null = no editor open; -1 = adding a new line; otherwise the line index.
  const [editing, setEditing] = React.useState<number | null>(null);

  return (
    <div className="grid gap-2">
      {value.length > 0 && (
        <ul className="grid gap-1">
          {value.map((line, i) => (
            <li
              key={`${i}-${line.drug}`}
              className="grid gap-2 border border-border-muted bg-surface-card px-3 py-2"
            >
              {editing === i ? (
                <LineEditor
                  initial={line}
                  onSave={(edited) => {
                    onChange(value.map((l, j) => (j === i ? edited : l)));
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-foreground">
                    {line.drug}
                    <span className="ml-2 font-normal text-muted-foreground">
                      {[line.dose, line.frequency, line.duration]
                        .filter(Boolean)
                        .join(" · ") || "fără detalii de dozaj"}
                    </span>
                    {line.cimCode && (
                      <Hint text="Găsit în nomenclatorul oficial; codul CIM merge pe rețetă">
                        <span className="ml-2 font-mono text-[11px] text-success">
                          CIM {line.cimCode}
                        </span>
                      </Hint>
                    )}
                  </p>
                  {!disabled && (
                    <span className="flex shrink-0 gap-1">
                      <NMButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(i)}
                        hint="Schimbați doza, frecvența sau durata"
                      >
                        Editează
                      </NMButton>
                      <NMButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Elimină ${line.drug}`}
                        hint="Scoateți medicamentul din notă"
                        onClick={() => {
                          onChange(value.filter((_, j) => j !== i));
                          setEditing(null);
                        }}
                      >
                        ×
                      </NMButton>
                    </span>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {!disabled &&
        (editing === -1 ? (
          <div className="border border-border-muted p-3">
            <LineEditor
              initial={EMPTY_LINE}
              onSave={(line) => {
                onChange([...value, line]);
                setEditing(null);
              }}
              onCancel={() => setEditing(null)}
            />
          </div>
        ) : (
          <NMButton
            type="button"
            size="sm"
            variant="ghost"
            className="justify-self-start"
            onClick={() => setEditing(-1)}
            hint="Căutați medicamentul în nomenclator și completați dozajul"
          >
            + Adaugă medicament
          </NMButton>
        ))}
    </div>
  );
}
