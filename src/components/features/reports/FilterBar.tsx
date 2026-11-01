"use client";

import * as React from "react";

import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { cn } from "@/lib/utils";

// Period presets + custom range, doctor and specialty selects. Pure UI —
// the dashboard owns the state and refetches.

import { presetRange, type Filters, type Preset } from "./period";
import { specialtyLabel } from "@/features/onboarding/specialties";
import { Hint } from "@/components/ui/hint";

export type { Filters, Preset };

const day = (iso: string) => iso.slice(0, 10);

const ALL = "__all__";

export function FilterBar({
  value,
  onChange,
  physicians,
  specialties,
  busy,
}: {
  value: Filters;
  onChange: (f: Filters) => void;
  physicians: { id: string; name: string; specialty: string | null }[];
  specialties: string[];
  busy?: boolean;
}) {
  const presets: { v: Preset; label: string; hint: string }[] = [
    { v: "1m", label: "1 lună", hint: "Ultima lună, până azi" },
    { v: "6m", label: "6 luni", hint: "Ultimele șase luni, până azi" },
    { v: "1y", label: "1 an", hint: "Ultimele 12 luni, până azi" },
    { v: "custom", label: "Personalizat", hint: "Alegeți dumneavoastră data de început și de sfârșit" },
  ];
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border border-border-muted bg-card p-4">
      <div className="grid gap-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">Perioadă</span>
        <div className="flex flex-wrap border border-border">
          {presets.map((p, i) => (
            <Hint key={p.v} text={p.hint} side="bottom">
              <button
                type="button"
                aria-pressed={value.preset === p.v}
                onClick={() =>
                  onChange(
                    p.v === "custom"
                      ? { ...value, preset: "custom" }
                      : { ...value, preset: p.v, ...presetRange(p.v) },
                  )
                }
                className={cn(
                  "cursor-pointer whitespace-nowrap px-3 py-2 font-mono text-xs uppercase tracking-[0.04em] transition-colors outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring",
                  i > 0 && "border-l border-border",
                  value.preset === p.v ? "bg-primary text-white" : "text-foreground hover:bg-muted",
                )}
              >
                {p.label}
              </button>
            </Hint>
          ))}
        </div>
      </div>

      {value.preset === "custom" && (
        <div className="flex items-end gap-2">
          <label className="grid gap-1.5">
            <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">De la</span>
            <input
              type="date"
              value={day(value.fromIso)}
              max={day(value.toIso)}
              onChange={(e) =>
                e.target.value && onChange({ ...value, fromIso: new Date(e.target.value + "T00:00:00").toISOString() })
              }
              className="h-9 border border-border bg-background px-2 font-mono text-xs text-foreground"
            />
          </label>
          <label className="grid gap-1.5">
            <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">Până la</span>
            <input
              type="date"
              value={day(value.toIso)}
              min={day(value.fromIso)}
              onChange={(e) =>
                e.target.value && onChange({ ...value, toIso: new Date(e.target.value + "T23:59:59").toISOString() })
              }
              className="h-9 border border-border bg-background px-2 font-mono text-xs text-foreground"
            />
          </label>
        </div>
      )}

      {physicians.length > 0 && (
        <div className="grid w-full gap-1.5 sm:w-auto">
          <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">Medic</span>
          <NMSelect
            value={value.physicianId ?? ALL}
            onValueChange={(v) => onChange({ ...value, physicianId: v === ALL ? null : v, specialty: null })}
          >
            <Hint text="Rapoartele unui singur medic sau ale tuturor" side="bottom">
              <NMSelectTrigger aria-label="Medic" className="h-9 w-full py-0 text-xs sm:w-52">
                <NMSelectValue />
              </NMSelectTrigger>
            </Hint>
            <NMSelectContent>
              <NMSelectItem value={ALL}>Toți medicii</NMSelectItem>
              {physicians.map((p) => (
                <NMSelectItem key={p.id} value={p.id}>{p.name}</NMSelectItem>
              ))}
            </NMSelectContent>
          </NMSelect>
        </div>
      )}

      {specialties.length > 1 && (
        <div className="grid w-full gap-1.5 sm:w-auto">
          <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">Specialitate</span>
          <NMSelect
            value={value.specialty ?? ALL}
            onValueChange={(v) => onChange({ ...value, specialty: v === ALL ? null : v, physicianId: null })}
          >
            <Hint text="Rapoartele unei singure specialități sau ale tuturor" side="bottom">
              <NMSelectTrigger aria-label="Specialitate" className="h-9 w-full py-0 text-xs sm:w-52">
                <NMSelectValue />
              </NMSelectTrigger>
            </Hint>
            <NMSelectContent>
              <NMSelectItem value={ALL}>Toate specialitățile</NMSelectItem>
              {specialties.map((s) => (
                <NMSelectItem key={s} value={s}>{specialtyLabel(s)}</NMSelectItem>
              ))}
            </NMSelectContent>
          </NMSelect>
        </div>
      )}

      <span aria-live="polite" className="ml-auto font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
        {busy ? "Se actualizează…" : null}
      </span>
    </div>
  );
}
