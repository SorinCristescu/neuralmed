"use client";

import * as React from "react";

import Link from "next/link";

import { addToCurrentMedication, reviewMedicationLine } from "@/features/scribe/server/actions";
import { MedicineCombobox } from "@/components/features/scribe/MedicineCombobox";
import type { MedicationLine } from "@/lib/ai/extraction/extract";
import type {
  ReviewFieldEntry,
  ReviewFieldStatus,
} from "@/features/scribe/server/review";
import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Medication per-line review (TASK-041, FR-012): every line carries its own
// confirm/edit/reject — deliberately heavier than the generic fields (US-007,
// § Voice & Tone: safety friction is intentional). NO bulk action exists,
// here or server-side.

const LINE_STATUS_LABEL: Record<ReviewFieldStatus, string> = {
  pending: "De confirmat",
  confirmed: "Confirmat",
  edited: "Editat",
  rejected: "Respins",
};

// What each status means: the badge's hint.
const LINE_STATUS_HINT: Record<ReviewFieldStatus, string> = {
  pending: "Propus de scrib; confirmați-l, editați-l sau respingeți-l",
  confirmed: "Intră în notă așa cum l-a propus scribul",
  edited: "Intră în notă cu corecturile dumneavoastră",
  rejected: "Nu intră în notă",
};

const LINE_STATUS_CLASS: Record<ReviewFieldStatus, string> = {
  pending: "bg-warning/10 text-warning",
  confirmed: "bg-success/10 text-success",
  edited: "bg-primary/10 text-primary",
  rejected: "bg-destructive/10 text-destructive",
};

export function LineEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: MedicationLine;
  onSave: (line: MedicationLine) => void;
  onCancel: () => void;
}) {
  const [line, setLine] = React.useState(initial);
  const set = (key: keyof MedicationLine) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setLine((prev) => ({ ...prev, [key]: e.target.value }));

  const save = () => {
    if (line.drug.trim() === "") {
      notify.error("Denumirea medicamentului este obligatorie.");
      return;
    }
    onSave({
      drug: line.drug.trim(),
      dose: line.dose?.trim() || null,
      frequency: line.frequency?.trim() || null,
      duration: line.duration?.trim() || null,
      cimCode: line.cimCode ?? null,
    });
  };

  return (
    <div
      className="grid gap-2"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onCancel();
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        }
      }}
    >
      <MedicineCombobox
        seedQuery={line.drug}
        onPick={(sel) =>
          setLine((prev) => ({ ...prev, drug: sel.drug, cimCode: sel.cimCode }))
        }
      />
      {line.cimCode ? (
        <p className="text-[11px] text-success">
          Legat de nomenclator (CIM {line.cimCode})
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-4">
        <NMInput
          aria-label="Medicament"
          placeholder="Medicament"
          value={line.drug}
          onChange={(e) =>
            // Editing the free-text name unbinds a prior nomenclator pick —
            // the stored line must never claim a CIM the text no longer matches.
            setLine((prev) => ({ ...prev, drug: e.target.value, cimCode: null }))
          }
        />
        <NMInput
          aria-label="Doză"
          placeholder="Doză (ex. 50 mg)"
          value={line.dose ?? ""}
          onChange={set("dose")}
        />
        <NMInput
          aria-label="Frecvență"
          placeholder="Frecvență"
          value={line.frequency ?? ""}
          onChange={set("frequency")}
        />
        <NMInput
          aria-label="Durată"
          placeholder="Durată"
          value={line.duration ?? ""}
          onChange={set("duration")}
        />
      </div>
      <div className="flex gap-2">
        <NMButton type="button" size="sm" onClick={save} hint="Linia intră în notă cu acest dozaj">
          Salvează linia
        </NMButton>
        <NMButton
          type="button"
          size="sm"
          variant="ghost"
          onClick={onCancel}
          hint="Închideți editarea fără să schimbați linia"
        >
          Renunță
        </NMButton>
      </div>
    </div>
  );
}

export function MedicationLines({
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
  const [editingIndex, setEditingIndex] = React.useState<number | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [pendingIndex, setPendingIndex] = React.useState<number | null>(null);
  // Lines already in the patient's current medication, this session (#179).
  const [inCurrent, setInCurrent] = React.useState<Set<string>>(new Set());

  const lines: MedicationLine[] = Array.isArray(entry.value)
    ? (entry.value as MedicationLine[])
    : [];
  const statuses: ReviewFieldStatus[] = lines.map(
    (_, i) => entry.lineStatuses?.[i] ?? "pending",
  );

  const act = async (
    lineIndex: number,
    action:
      | { kind: "confirm" }
      | { kind: "reject" }
      | { kind: "edit"; line: MedicationLine }
      | { kind: "add"; line: MedicationLine },
  ) => {
    setPendingIndex(lineIndex);
    try {
      const result = await reviewMedicationLine({
        visitId,
        fieldKey,
        lineIndex,
        action,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      onEntryChange(result.data.entry);
      // Close only the surface this action came from — confirming/rejecting
      // one line must not collapse an editor open on another line (which
      // would discard the physician's uncommitted input there).
      if (action.kind === "edit") setEditingIndex(null);
      if (action.kind === "add") setAdding(false);
    } catch {
      notify.error("Acțiunea nu a fost salvată — reîncercați.");
    } finally {
      setPendingIndex(null);
    }
  };

  // „Adaugă și la medicația curentă” (7.13, #179): the line also goes into
  // the patient's record, confirmed by this physician; never twice.
  const addCurrent = async (lineIndex: number, line: MedicationLine) => {
    setPendingIndex(lineIndex);
    try {
      const result = await addToCurrentMedication({ visitId, line });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setInCurrent((prev) => new Set(prev).add(line.drug));
      notify.success(
        result.data.added
          ? `${result.data.name} este acum în medicația curentă.`
          : `${result.data.name} era deja în medicația curentă.`,
      );
    } catch {
      notify.error("Medicamentul nu a fost adăugat — reîncercați.");
    } finally {
      setPendingIndex(null);
    }
  };

  return (
    <div className="grid gap-2">
      {lines.length === 0 && (
        <p className="text-sm text-faint">— niciun medicament identificat —</p>
      )}
      {lines.map((line, i) => {
        const status = statuses[i];
        const busy = pendingIndex === i;
        return (
          <div
            key={i}
            className={cn(
              "grid gap-2 border-2 p-3",
              status === "pending" ? "border-warning/60" : "border-border-muted",
              status === "rejected" && "opacity-60",
            )}
          >
            {editingIndex === i ? (
              <LineEditor
                initial={line}
                onSave={(edited) => void act(i, { kind: "edit", line: edited })}
                onCancel={() => setEditingIndex(null)}
              />
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <p
                    className={cn(
                      "text-sm font-medium text-foreground",
                      status === "rejected" && "line-through",
                    )}
                  >
                    {line.drug}
                    <span className="ml-2 font-normal text-muted-foreground">
                      {[line.dose, line.frequency, line.duration]
                        .filter(Boolean)
                        .join(" · ") || "fără detalii de dozaj"}
                    </span>
                  </p>
                  <Hint text={LINE_STATUS_HINT[status]}>
                    <span
                      className={cn(
                        "shrink-0 px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em]",
                        LINE_STATUS_CLASS[status],
                      )}
                    >
                      {LINE_STATUS_LABEL[status]}
                    </span>
                  </Hint>
                </div>
                {!readOnly && (
                  <div className="flex flex-wrap gap-2">
                    {status !== "confirmed" && status !== "rejected" && (
                      <NMButton
                        size="sm"
                        disabled={busy}
                        onClick={() => void act(i, { kind: "confirm" })}
                        hint="Medicamentul intră în notă așa cum l-a propus scribul"
                      >
                        Confirmă linia
                      </NMButton>
                    )}
                    <NMButton
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setEditingIndex(i)}
                      hint="Corectați medicamentul sau dozajul înainte să intre în notă"
                    >
                      Editează
                    </NMButton>
                    {status !== "rejected" && (
                      <NMButton
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void act(i, { kind: "reject" })}
                        hint="Medicamentul nu intră în notă"
                      >
                        Respinge
                      </NMButton>
                    )}
                    {(status === "confirmed" || status === "edited") &&
                      (inCurrent.has(line.drug) ? (
                        <span className="self-center font-mono text-[11px] uppercase tracking-[0.04em] text-success">
                          În medicația curentă
                        </span>
                      ) : (
                        <NMButton
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void addCurrent(i, line)}
                          hint="Medicamentul intră și în medicația curentă din fișa pacientului"
                        >
                          Adaugă și la medicația curentă
                        </NMButton>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}

      {!readOnly &&
        (adding ? (
          <div className="border-2 border-dashed border-border-muted p-3">
            <LineEditor
              initial={{ drug: "", dose: null, frequency: null, duration: null }}
              onSave={(line) => void act(-1, { kind: "add", line })}
              onCancel={() => setAdding(false)}
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <NMButton
              size="sm"
              variant="ghost"
              onClick={() => setAdding(true)}
              hint="Adăugați un medicament pe care scribul nu l-a prins"
            >
              + Adaugă medicament
            </NMButton>
            <Hint text="Căutați în nomenclator, cu informațiile oficiale, și adăugați în vizită">
              <Link
                href={`/medications?visit=${visitId}`}
                className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground underline-offset-4 hover:underline"
              >
                Caută în nomenclator
              </Link>
            </Hint>
          </div>
        ))}
    </div>
  );
}
