"use client";

import * as React from "react";

import type { FormField } from "@/features/forms/schema";
import type {
  Icd10Selection,
  MedicationLine,
} from "@/lib/ai/extraction/extract";
import type { ReviewFieldEntry } from "@/features/scribe/server/review";
import { checkFieldAction } from "@/features/scribe/review-gate";
import { Icd10Combobox } from "@/components/features/scribe/Icd10Combobox";
import { MedicationLines } from "@/components/features/scribe/MedicationLines";
import { NMButton } from "@/components/nm/button";
import { NMInput, NMTextarea } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { cn } from "@/lib/utils";

// One field row of the review pane (TASK-040): value + confidence +
// evidence grounding, status chip, and the per-field actions. Safety-typed
// fields (icd10 / medication) display here but edit through their dedicated
// TASK-041 components — the generic editor refuses them.

const STATUS_LABEL: Record<ReviewFieldEntry["status"], string> = {
  pending: "De revizuit",
  confirmed: "Confirmat",
  edited: "Editat",
  rejected: "Respins",
};

// What each status means: the badge's hint.
const STATUS_HINT: Record<ReviewFieldEntry["status"], string> = {
  pending: "Valoare propusă de scrib; confirmați-o, editați-o sau respingeți-o",
  confirmed: "Ați confirmat valoarea propusă de scrib",
  edited: "Ați corectat valoarea propusă de scrib",
  rejected: "Ați respins valoarea; câmpul rămâne gol în notă",
};

const STATUS_CLASS: Record<ReviewFieldEntry["status"], string> = {
  pending: "bg-surface-card text-muted-foreground",
  confirmed: "bg-success/10 text-success",
  edited: "bg-primary/10 text-primary",
  rejected: "bg-destructive/10 text-destructive",
};

function optionLabel(field: FormField, value: string): string {
  return field.options?.find((o) => o.value === value)?.label ?? value;
}

export function displayValue(
  field: FormField,
  value: ReviewFieldEntry["value"],
): string {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "Da" : "Nu";
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    if (typeof value[0] === "string") {
      // icd10 AI search terms display raw; option values map to labels.
      if (field.safetyType === "icd10") {
        return (value as string[]).join(", ");
      }
      return (value as string[]).map((v) => optionLabel(field, v)).join(", ");
    }
    if ("code" in (value[0] as object)) {
      return (value as Icd10Selection[])
        .map((s) => `${s.code} — ${s.name}`)
        .join("\n");
    }
    return (value as MedicationLine[])
      .map((l) =>
        [l.drug, l.dose, l.frequency, l.duration].filter(Boolean).join(" · "),
      )
      .join("\n");
  }
  if (field.type === "select" || field.type === "scale") {
    return optionLabel(field, value);
  }
  return field.unit ? `${value} ${field.unit}` : String(value);
}

function Editor({
  field,
  initial,
  onSave,
  onCancel,
}: {
  field: FormField;
  initial: ReviewFieldEntry["value"];
  onSave: (value: unknown) => void;
  onCancel: () => void;
}) {
  const [text, setText] = React.useState(
    typeof initial === "string" ? initial : "",
  );
  const [flag, setFlag] = React.useState(initial === true);
  const [multi, setMulti] = React.useState<string[]>(
    Array.isArray(initial) && typeof initial[0] === "string"
      ? (initial as string[])
      : [],
  );
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  React.useEffect(() => {
    (inputRef.current ?? textareaRef.current)?.focus();
  }, []);

  const save = () => {
    switch (field.type) {
      case "checkbox":
        return onSave(flag);
      case "multiselect":
        return onSave(multi);
      case "select":
      case "scale":
        return onSave(text || null);
      default:
        return onSave(text.trim() === "" ? null : text.trim());
    }
  };

  // Enter saves (except textarea), Escape cancels — handled here so the
  // list-level shortcuts never fire mid-edit.
  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    } else if (e.key === "Enter" && field.type !== "textarea") {
      e.preventDefault();
      save();
    }
  };

  return (
    <div className="grid gap-2" onKeyDown={onKeyDown}>
      {field.type === "textarea" ? (
        <NMTextarea
          ref={textareaRef}
          value={text}
          rows={3}
          onChange={(e) => setText(e.target.value)}
          aria-label={field.label}
        />
      ) : field.type === "checkbox" ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            ref={inputRef}
            type="checkbox"
            checked={flag}
            onChange={(e) => setFlag(e.target.checked)}
          />
          {field.label}
        </label>
      ) : field.type === "multiselect" ? (
        <div className="grid gap-1">
          {(field.options ?? []).map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={multi.includes(o.value)}
                onChange={(e) =>
                  setMulti((prev) =>
                    e.target.checked
                      ? [...prev, o.value]
                      : prev.filter((v) => v !== o.value),
                  )
                }
              />
              {o.label}
            </label>
          ))}
        </div>
      ) : field.type === "select" || field.type === "scale" ? (
        <NMSelect value={text} onValueChange={setText}>
          <NMSelectTrigger aria-label={field.label}>
            <NMSelectValue placeholder="Alegeți…" />
          </NMSelectTrigger>
          <NMSelectContent>
            {(field.options ?? []).map((o) => (
              <NMSelectItem key={o.value} value={o.value}>
                {o.label}
              </NMSelectItem>
            ))}
          </NMSelectContent>
        </NMSelect>
      ) : (
        <NMInput
          ref={inputRef}
          type={field.type === "date" ? "date" : "text"}
          inputMode={field.type === "number" ? "decimal" : undefined}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={field.label}
        />
      )}
      <div className="flex gap-2">
        <NMButton size="sm" onClick={save} hint="Păstrați valoarea corectată; merge și Enter">
          Salvează (Enter)
        </NMButton>
        <NMButton
          size="sm"
          variant="ghost"
          onClick={onCancel}
          hint="Renunțați la modificare; rămâne valoarea propusă. Merge și Esc"
        >
          Renunță (Esc)
        </NMButton>
      </div>
    </div>
  );
}

export const FieldReview = React.forwardRef<
  HTMLDivElement,
  {
    visitId: string;
    field: FormField;
    entry: ReviewFieldEntry;
    focused: boolean;
    editing: boolean;
    readOnly: boolean;
    onFocus: () => void;
    onConfirm: () => void;
    onReject: () => void;
    onEditStart: () => void;
    onEditSave: (value: unknown) => void;
    onEditCancel: () => void;
    onEntryChange: (entry: ReviewFieldEntry) => void;
  }
>(function FieldReview(
  {
    visitId,
    field,
    entry,
    focused,
    editing,
    readOnly,
    onFocus,
    onConfirm,
    onReject,
    onEditStart,
    onEditSave,
    onEditCancel,
    onEntryChange,
  },
  ref,
) {
  const isMedication = field.safetyType === "medication";
  const isIcd10 = field.safetyType === "icd10";
  const lowConfidence = entry.status === "pending" && entry.confidence < 0.6;

  // Which buttons exist at all, derived from the ONE shared predicate rather
  // than re-deriving FR-012/FR-013 here for the fourth time (audit R-2). If a
  // safety rule changes, the button disappears and the server refuses from the
  // same source — they cannot drift apart.
  const editable = !checkFieldAction(field, entry.value, "edit").blocked;
  const confirmable = !checkFieldAction(field, entry.value, "confirm").blocked;
  const rejectable = !checkFieldAction(field, entry.value, "reject").blocked;

  return (
    <div
      ref={ref}
      tabIndex={focused ? 0 : -1}
      onFocus={onFocus}
      className={cn(
        "grid gap-2 border-l-2 border-transparent bg-card p-4 outline-none",
        focused && "border-l-primary bg-surface-card",
      )}
      role="group"
      aria-label={field.label}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
          {field.label}
          {field.required && <span className="text-destructive"> *</span>}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {entry.value !== null && entry.status === "pending" && (
            <Hint
              text={
                lowConfidence
                  ? "Cât de sigur e scribul de valoare: scăzut, verificați-o cu atenție"
                  : "Cât de sigur e scribul de valoarea extrasă din conversație"
              }
            >
              <span
                className={cn(
                  "font-mono text-[11px] tabular-nums",
                  lowConfidence ? "text-warning" : "text-faint",
                )}
              >
                {Math.round(entry.confidence * 100)}%
              </span>
            </Hint>
          )}
          <Hint text={STATUS_HINT[entry.status]}>
            <span
              className={cn(
                "px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em]",
                STATUS_CLASS[entry.status],
              )}
            >
              {STATUS_LABEL[entry.status]}
            </span>
          </Hint>
        </span>
      </div>

      {editing && editable ? (
        <Editor
          field={field}
          initial={entry.value}
          onSave={onEditSave}
          onCancel={onEditCancel}
        />
      ) : focused && isMedication ? (
        <>
          <MedicationLines
            visitId={visitId}
            fieldKey={field.key}
            entry={entry}
            readOnly={readOnly}
            onEntryChange={onEntryChange}
          />
          {entry.evidence && (
            <p className="border-l-2 border-border-muted pl-2 text-xs text-muted-foreground">
              „{entry.evidence}”
            </p>
          )}
        </>
      ) : focused && isIcd10 ? (
        <>
          <Icd10Combobox
            visitId={visitId}
            fieldKey={field.key}
            entry={entry}
            readOnly={readOnly}
            onEntryChange={onEntryChange}
          />
          {entry.evidence && (
            <p className="border-l-2 border-border-muted pl-2 text-xs text-muted-foreground">
              „{entry.evidence}”
            </p>
          )}
        </>
      ) : (
        <>
          <p
            className={cn(
              "whitespace-pre-wrap text-sm",
              entry.value === null ? "text-faint" : "text-foreground",
              entry.status === "rejected" && "line-through opacity-60",
            )}
          >
            {entry.value === null
              ? "— negăsit în transcriere —"
              : displayValue(field, entry.value)}
          </p>
          {entry.evidence && (
            <p className="border-l-2 border-border-muted pl-2 text-xs text-muted-foreground">
              „{entry.evidence}”
            </p>
          )}
        </>
      )}
      {focused && !readOnly && !editing && (
        <div className="flex flex-wrap gap-2">
          {confirmable && (
            <NMButton
              size="sm"
              variant="ghost"
              onClick={onConfirm}
              hint="Valoarea propusă intră în notă așa cum e; merge și Enter"
            >
              Confirmă (Enter)
            </NMButton>
          )}
          {editable && (
            <NMButton
              size="sm"
              variant="ghost"
              onClick={onEditStart}
              hint="Corectați valoarea înainte să intre în notă; merge și tasta E"
            >
              Editează (E)
            </NMButton>
          )}
          {rejectable && (
            <NMButton
              size="sm"
              variant="ghost"
              onClick={onReject}
              hint="Valoarea nu intră în notă; merge și tasta R"
            >
              Respinge (R)
            </NMButton>
          )}
        </div>
      )}
    </div>
  );
});
