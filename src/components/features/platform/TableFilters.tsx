"use client";

import { Search } from "lucide-react";

import { NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";

// The filter row above a platform table (Cereri demo, Pacienți): a labelled
// search box and labelled dropdowns, all the same compact height.

export function FilterSearch({
  id,
  placeholder,
  value,
  onChange,
  className,
}: {
  id: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div className={className ? `grid gap-2 ${className}` : "grid gap-2"}>
      <NMLabel htmlFor={id}>Căutare</NMLabel>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
        />
        <NMInput
          id={id}
          type="search"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="py-2 pl-9 text-xs"
        />
      </div>
    </div>
  );
}

// With `count`, each option shows how many rows it would leave.
export function FilterSelect<T extends string>({
  id,
  label,
  options,
  labels,
  value,
  onChange,
  count,
}: {
  id: string;
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (v: T) => void;
  count?: (v: T) => number;
}) {
  return (
    <div className="grid gap-2">
      <NMLabel htmlFor={id}>{label}</NMLabel>
      <NMSelect value={value} onValueChange={(v) => onChange(v as T)}>
        <NMSelectTrigger id={id} className="py-2 text-xs">
          <NMSelectValue />
        </NMSelectTrigger>
        <NMSelectContent>
          {options.map((o) => (
            <NMSelectItem key={o} value={o}>
              {count ? `${labels[o]} · ${count(o)}` : labels[o]}
            </NMSelectItem>
          ))}
        </NMSelectContent>
      </NMSelect>
    </div>
  );
}
