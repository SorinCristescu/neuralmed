"use client";

import * as React from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";

import { Canvas } from "@/components/features/form-builder/Canvas";
import { Palette } from "@/components/features/form-builder/Palette";
import { newField, PALETTE } from "@/features/forms/builder";
import type { FormField, FormSchema } from "@/features/forms/schema";
import { saveDraft } from "@/features/forms/server/actions";
import { notify } from "@/lib/toast";

// Builder shell (TASK-018): drag from the palette, drop on the canvas,
// reorder, delete — every change autosaves the working draft (debounced
// saveDraft). Property editing, live preview and publish arrive in TASK-019.

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

const SAVE_LABEL: Record<SaveState, string> = {
  idle: "",
  dirty: "Modificări nesalvate…",
  saving: "Se salvează…",
  saved: "✓ Salvat",
  error: "Eroare la salvare — reîncercăm",
};

export function BuilderShell({
  templateId,
  templateName,
  initialSchema,
}: {
  templateId: string;
  templateName: string;
  initialSchema: FormSchema;
}) {
  const [fields, setFields] = React.useState<FormField[]>(initialSchema.fields);
  const [activeDrag, setActiveDrag] = React.useState<string | null>(null);
  const [saveState, setSaveState] = React.useState<SaveState>("idle");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // Debounced autosave: any fields change (after mount) schedules a save;
  // a save already in flight never blocks the next schedule.
  const mounted = React.useRef(false);
  React.useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    setSaveState("dirty");
    const timer = setTimeout(async () => {
      setSaveState("saving");
      try {
        const result = await saveDraft({
          templateId,
          schema: {
            title: initialSchema.title,
            locale: "ro",
            fields,
          },
        });
        if (result.ok) {
          setSaveState("saved");
        } else {
          setSaveState("error");
          notify.error(result.error.message);
        }
      } catch {
        setSaveState("error");
        notify.error("Salvarea automată a eșuat — verificați conexiunea.");
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [fields, templateId, initialSchema.title]);

  function handleDragStart(event: DragStartEvent) {
    setActiveDrag(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;

    const source = active.data.current?.source;

    if (source === "palette") {
      const item = PALETTE.find(
        (p) => p.id === active.data.current?.paletteId,
      );
      if (!item) return;
      setFields((current) => {
        const keys = new Set(current.map((f) => f.key));
        const field = newField(item, keys);
        // Dropped over a row → insert before it; over the canvas → append.
        const overIndex = current.findIndex((f) => f.key === over.id);
        if (overIndex === -1) return [...current, field];
        return [
          ...current.slice(0, overIndex),
          field,
          ...current.slice(overIndex),
        ];
      });
      return;
    }

    // Canvas reorder.
    if (active.id !== over.id) {
      setFields((current) => {
        const from = current.findIndex((f) => f.key === active.id);
        const to = current.findIndex((f) => f.key === over.id);
        if (from === -1 || to === -1) return current;
        return arrayMove(current, from, to);
      });
    }
  }

  function handleDelete(key: string) {
    setFields((current) => current.filter((f) => f.key !== key));
  }

  const draggedPaletteItem = activeDrag?.startsWith("palette:")
    ? PALETTE.find((p) => `palette:${p.id}` === activeDrag)
    : null;

  return (
    <div className="grid gap-4">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="font-sans text-2xl font-bold tracking-tight">
          {templateName}
        </h1>
        <p
          aria-live="polite"
          className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground"
        >
          {SAVE_LABEL[saveState]}
        </p>
      </header>

      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveDrag(null)}
      >
        <div className="flex items-start gap-6">
          <Palette />
          <Canvas fields={fields} onDelete={handleDelete} />
        </div>
        <DragOverlay>
          {draggedPaletteItem && (
            <div className="border border-primary bg-card p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] shadow-lg">
              {draggedPaletteItem.label}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
