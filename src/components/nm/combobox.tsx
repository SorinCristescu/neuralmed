"use client";

import * as React from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Check, ChevronDown, Search } from "lucide-react";

import { cn } from "@/lib/utils";

// NeuralMed searchable select — flat, radius-0, mono, on the Radix Popover
// primitive (the NM DS look, not shadcn's rounded combobox). Type to filter,
// arrows + Enter to pick, click to select.
export function NMCombobox({
  options,
  value,
  onChange,
  id,
  placeholder = "Selectați…",
  searchPlaceholder = "Căutați…",
  emptyText = "Niciun rezultat",
  disabled,
  "aria-invalid": ariaInvalid,
}: {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  "aria-invalid"?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : [...options];
  }, [options, query]);

  function search(next: string) {
    setQuery(next);
    setActive(0);
  }

  function select(v: string) {
    onChange(v);
    setOpen(false);
    setQuery("");
  }

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[active]) select(filtered[active]);
    }
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          className={cn(
            "flex w-full items-center justify-between gap-2 rounded-none border border-border bg-card px-3 py-3 font-mono text-sm tracking-[0.04em] text-foreground outline-none transition-colors duration-150 ease-out focus-visible:border-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-default disabled:bg-surface-card disabled:text-muted-foreground",
            ariaInvalid && "border-destructive",
          )}
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value || placeholder}
          </span>
          <ChevronDown className="size-4 shrink-0 text-faint" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          className="z-50 w-(--radix-popover-trigger-width) border border-border bg-card text-foreground outline-none"
        >
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="size-4 shrink-0 text-faint" />
            <input
              autoFocus
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={handleKey}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent font-mono text-sm tracking-[0.04em] text-foreground outline-none placeholder:text-faint"
            />
          </div>
          <ul role="listbox" className="max-h-60 overflow-y-auto p-1">
            {filtered.length === 0 && (
              <li className="px-3 py-2 font-mono text-xs text-faint">
                {emptyText}
              </li>
            )}
            {filtered.map((o, i) => (
              <li key={o} role="option" aria-selected={o === value}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => select(o)}
                  className={cn(
                    "flex w-full items-center justify-between px-3 py-2 text-left font-mono text-sm tracking-[0.04em] outline-none",
                    i === active && "bg-surface-card",
                  )}
                >
                  {o}
                  {o === value && <Check className="size-4 shrink-0" />}
                </button>
              </li>
            ))}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
