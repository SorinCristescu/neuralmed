"use client";

import * as React from "react";
import { useDraggable } from "@dnd-kit/core";
import { Lock } from "lucide-react";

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
        "grid w-full cursor-grab gap-1 border border-border-muted bg-card p-3 text-left transition-colors duration-150 ease-out hover:border-primary",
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
    </button>
  );
}

export function Palette() {
  const base = PALETTE.filter((i) => !i.safetyType);
  const safety = PALETTE.filter((i) => i.safetyType);

  return (
    <aside
      aria-label="Paletă de câmpuri"
      className="grid w-44 shrink-0 content-start gap-2 lg:w-60"
    >
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Câmpuri
      </h2>
      {base.map((item) => (
        <PaletteEntry key={item.id} item={item} />
      ))}
      <h2 className="mt-3 flex items-center gap-1.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        <Lock aria-hidden className="size-3" /> Câmpuri cu reguli de siguranță
      </h2>
      {safety.map((item) => (
        <PaletteEntry key={item.id} item={item} />
      ))}
    </aside>
  );
}
