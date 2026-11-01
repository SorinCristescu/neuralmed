"use client";

import * as React from "react";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Lock, Trash2 } from "lucide-react";

import type { FormField } from "@/features/forms/schema";
import { recordTargetLabel } from "@/features/forms/record-targets";
import { builderExplanationFor } from "@/features/forms/safety-types";
import { cn } from "@/lib/utils";
import { Hint } from "@/components/ui/hint";

// Builder canvas (TASK-018): the draft's field list as a sortable column.
// Rows reorder by drag (grip), delete inline, and palette drops insert at
// the hovered position. Selection/property editing arrives with TASK-019.

const TYPE_LABELS: Record<FormField["type"], string> = {
  text: "Text scurt",
  textarea: "Text lung",
  number: "Număr",
  scale: "Scară",
  checkbox: "Bifă",
  select: "Alegere unică",
  multiselect: "Alegeri multiple",
  date: "Dată",
  section: "Secțiune",
};

// The explanation shown to the authoring physician comes from the safety-type
// registry (W2), which is the single source of truth for what each type
// actually does. It used to be a local constant here, which is how `red_flag`
// came to promise "orice valoare pozitivă creează automat o escaladare către
// medic" while no escalation existed anywhere (audit W0-1). A type with no
// registry policy now yields no explanation, because there is nothing true to
// say about it.

function CanvasRow({
  field,
  selected,
  issues,
  onSelect,
  onDelete,
}: {
  field: FormField;
  selected: boolean;
  issues: string[];
  onSelect: (key: string) => void;
  onDelete: (key: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: field.key, data: { source: "canvas" } });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={() => onSelect(field.key)}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "flex min-w-0 cursor-pointer items-center gap-3 border border-border-muted bg-card p-3 transition-colors duration-150 ease-out",
        field.type === "section" && "border-l-2 border-l-ink bg-surface-card",
        field.safetyType && "border-l-2 border-l-primary",
        selected && "border-primary",
        issues.length > 0 && "border-destructive",
        isDragging && "z-10 opacity-60",
      )}
    >
      <Hint text="Trageți ca să mutați câmpul" side="left">
        <button
          type="button"
          aria-label={`Mută câmpul ${field.label}`}
          {...listeners}
          {...attributes}
          className="cursor-grab text-faint outline-none hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
        >
          <GripVertical className="size-4" />
        </button>
      </Hint>

      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-sm text-foreground">
          {field.label}
          {field.required && <span className="text-destructive"> *</span>}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
          <span>{TYPE_LABELS[field.type]}</span>
          <span className="text-faint">· {field.key}</span>
          {field.unit && <span className="text-faint">· {field.unit}</span>}
        </p>
        {field.safetyType && builderExplanationFor(field.safetyType) && (
          <p className="mt-1 flex items-start gap-1.5 font-mono text-[11px] leading-snug text-primary">
            <Lock aria-hidden className="mt-0.5 size-3 shrink-0" />
            {builderExplanationFor(field.safetyType)}
          </p>
        )}
        {field.recordTarget && (
          <p className="mt-1 font-mono text-[11px] leading-snug text-primary">
            → Fișa medicală: {recordTargetLabel(field.recordTarget)}
          </p>
        )}
        {issues.map((message) => (
          <p
            key={message}
            role="alert"
            className="mt-1 font-mono text-[11px] uppercase tracking-[0.04em] text-destructive"
          >
            {message}
          </p>
        ))}
      </div>

      <Hint text="Șterge câmpul din formular" side="left">
        <button
          type="button"
          aria-label={`Șterge câmpul ${field.label}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(field.key);
          }}
          className="shrink-0 text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-destructive focus-visible:text-destructive"
        >
          <Trash2 className="size-4" />
        </button>
      </Hint>
    </li>
  );
}

export function Canvas({
  fields,
  selectedKey,
  issues,
  onSelect,
  onDelete,
}: {
  fields: FormField[];
  selectedKey: string | null;
  issues: Record<string, string[]>;
  onSelect: (key: string) => void;
  onDelete: (key: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "canvas" });

  return (
    <SortableContext
      items={fields.map((f) => f.key)}
      strategy={verticalListSortingStrategy}
    >
      <ol
        ref={setNodeRef}
        aria-label="Câmpurile formularului"
        className={cn(
          // The full shrink chain: min-w-0 lets the canvas shrink as a flex
          // child, and the explicit minmax(0,1fr) column lets rows shrink
          // below their content width — otherwise a long truncated label
          // (consent clauses) sets the row's minimum and breaks the 50/50
          // column split. No max-width: the list fills its half exactly.
          "grid min-h-64 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-2 border border-dashed border-border-muted p-3 transition-colors duration-150 ease-out",
          isOver && "border-primary bg-primary-soft/40",
        )}
      >
        {fields.length === 0 && (
          <li className="flex min-h-56 items-center justify-center px-4 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
            Apăsați „Adaugă secțiune” și trageți câmpuri aici
          </li>
        )}
        {fields.map((field) => (
          <CanvasRow
            key={field.key}
            field={field}
            selected={field.key === selectedKey}
            issues={issues[field.key] ?? []}
            onSelect={onSelect}
            onDelete={onDelete}
          />
        ))}
      </ol>
    </SortableContext>
  );
}
