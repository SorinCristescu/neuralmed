"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

import { getCalendarCells } from "@/components/features/schedule/calendar/helpers";
import { MAX_DEMO_DATES } from "@/features/platform/demoSchema";
import { cn } from "@/lib/utils";

// Multi-date preferred-day picker for the demo form. Reuses the app's own
// Monday-first month grid (getCalendarCells) — the same helper the scheduling
// calendar uses — so it is literally "our component", zero new deps. Weekends
// and past days are disabled (a demo is a weekday business call); up to
// MAX_DATES days can be picked.

const WEEK_DAYS_RO = ["Lun", "Mar", "Mie", "Joi", "Vin", "Sâm", "Dum"];
export const MAX_DATES = MAX_DEMO_DATES;

// Local yyyy-mm-dd (NOT toISOString — that shifts by timezone).
function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

export function DemoDatePicker({
  value,
  onChange,
  id,
  "aria-invalid": ariaInvalid,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  id?: string;
  "aria-invalid"?: boolean;
}) {
  const today = React.useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);
  const [month, setMonth] = React.useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );

  const cells = React.useMemo(() => getCalendarCells(month), [month]);
  const selected = new Set(value);
  const atCurrentMonth =
    month.getFullYear() === today.getFullYear() &&
    month.getMonth() === today.getMonth();
  const monthLabel = month.toLocaleDateString("ro-RO", {
    month: "long",
    year: "numeric",
  });

  function toggle(iso: string) {
    if (selected.has(iso)) onChange(value.filter((v) => v !== iso));
    else if (value.length < MAX_DATES) onChange([...value, iso].sort());
  }

  return (
    <div
      id={id}
      aria-invalid={ariaInvalid}
      className={cn(
        "border border-border bg-card",
        ariaInvalid && "border-destructive",
      )}
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={() =>
            setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
          }
          disabled={atCurrentMonth}
          aria-label="Luna anterioară"
          className="p-1 text-faint hover:text-foreground disabled:opacity-30"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground">
          {monthLabel}
        </span>
        <button
          type="button"
          onClick={() =>
            setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
          }
          aria-label="Luna următoare"
          className="p-1 text-faint hover:text-foreground"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-px p-2">
        {WEEK_DAYS_RO.map((w) => (
          <div
            key={w}
            className="py-1 text-center font-mono text-[10px] uppercase text-faint"
          >
            {w}
          </div>
        ))}
        {cells.map((c) => {
          const iso = isoOf(c.date);
          const weekend = c.date.getDay() === 0 || c.date.getDay() === 6;
          const past = c.date < today;
          const disabled = !c.currentMonth || past || weekend;
          const isSel = selected.has(iso);
          const full = !isSel && value.length >= MAX_DATES;
          return (
            <button
              key={iso}
              type="button"
              disabled={disabled || full}
              onClick={() => toggle(iso)}
              className={cn(
                "aspect-square font-mono text-sm transition-colors",
                !c.currentMonth && "invisible",
                disabled && c.currentMonth && "text-faint",
                !disabled && !full && "hover:bg-surface-card",
                isSel &&
                  "bg-primary text-primary-foreground hover:bg-primary-strong",
              )}
            >
              {c.day}
            </button>
          );
        })}
      </div>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-1 border-t border-border p-2">
          {value.map((iso) => {
            const [y, m, d] = iso.split("-").map(Number);
            const lbl = new Date(y, m - 1, d).toLocaleDateString("ro-RO", {
              day: "numeric",
              month: "short",
            });
            return (
              <button
                key={iso}
                type="button"
                onClick={() => onChange(value.filter((v) => v !== iso))}
                className="inline-flex items-center gap-1 border border-border bg-surface-card px-2 py-1 font-mono text-[11px] text-foreground hover:border-destructive"
              >
                {lbl}
                <X className="size-3" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
