"use client";

import * as React from "react";
import { useDraggable } from "@dnd-kit/core";
import { Lock, Move } from "lucide-react";

import { PALETTE, type PaletteItem } from "@/features/forms/builder";
import { cn } from "@/lib/utils";

// Typed field palette (TASK-018). Items drag onto the canvas; safety-typed
// entries are visually distinct (indigo-soft + lock badge) and explain their
// enforced behavior inline.

function PaletteEntry({ item }: { item: PaletteItem }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette:${item.id}`,
    data: { source: "palette", paletteId: item.id },
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...attributes}
      className={cn(
        "group relative grid w-full cursor-grab gap-1 border border-border-muted bg-card p-3 text-left transition-colors duration-150 ease-out hover:border-primary",
        "outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring",
        item.safetyType && "border-primary/40 bg-primary-soft",
        isDragging && "opacity-40",
      )}
    >
      <span className="flex items-center gap-1.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground">
        {item.safetyType && (
          <Lock aria-hidden className="size-3 shrink-0 text-primary" />
        )}
        {item.label}
      </span>
      <span className="font-mono text-[11px] leading-snug text-muted-foreground">
        {item.hint}
      </span>
      {/* Hover affordance: overlay inviting the drag onto Secțiuni formular.
          pointer-events-none so the drag pointerdown still lands on the
          button; hidden while a drag is in progress. */}
      {!isDragging && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 grid place-items-center gap-0 bg-primary/90 p-2 text-center opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <Move className="mx-auto size-4 text-primary-foreground" />
          <span className="font-mono text-[10px] font-medium uppercase leading-snug tracking-[0.04em] text-primary-foreground">
            Trageți în Secțiuni formular
          </span>
        </span>
      )}
    </button>
  );
}

// Width-free list: the palette drawer (BuilderShell) owns the width, the
// fixed "Câmpuri" header and the vertical scroll.
export function Palette() {
  const base = PALETTE.filter((i) => !i.safetyType);
  const safety = PALETTE.filter((i) => i.safetyType);

  return (
    <div className="grid w-full content-start gap-2">
      {base.map((item) => (
        <PaletteEntry key={item.id} item={item} />
      ))}
      <h3 className="mt-3 flex items-center gap-1.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        <Lock aria-hidden className="size-3" /> Câmpuri cu reguli de siguranță
      </h3>
      {safety.map((item) => (
        <PaletteEntry key={item.id} item={item} />
      ))}
    </div>
  );
}
