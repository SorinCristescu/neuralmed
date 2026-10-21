"use client";

import * as React from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

import { STATUS_LABEL } from "./catalog";
import { OutputView } from "./OutputView";

type Step = {
  nodeId: string;
  name: string;
  status: string;
  itemCount: number;
  attempt: number;
  error: string | null;
  output: Record<string, Record<string, unknown>[]> | null;
  ms: number | null;
};

// The run's timeline: one row per executed node; open a row for its items.
export function RunSteps({ steps }: { steps: Step[] }) {
  const [open, setOpen] = React.useState<string | null>(steps.find((s) => s.status === "failed")?.nodeId ?? null);
  if (steps.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Niciun pas executat încă.
      </p>
    );
  }
  return (
    <ol className="grid gap-2">
      {steps.map((s, i) => {
        const expanded = open === s.nodeId;
        return (
          <li key={s.nodeId} className={cn("border", s.status === "failed" ? "border-destructive" : "border-border")}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? null : s.nodeId)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left font-mono text-sm"
            >
              {expanded ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
              <span className="w-6 text-xs text-muted-foreground">{i + 1}</span>
              <span className="flex-1 truncate font-medium">{s.name}</span>
              <span className="text-xs uppercase">{STATUS_LABEL[s.status] ?? s.status}</span>
              <span className="w-24 text-right text-xs text-muted-foreground">{s.itemCount} elemente</span>
              <span className="w-16 text-right text-xs text-muted-foreground">{s.ms === null ? "—" : `${s.ms} ms`}</span>
            </button>
            {expanded && (
              <div className="border-t border-border-muted px-4 pb-4">
                {s.attempt > 1 && <p className="pt-3 font-mono text-[11px] text-muted-foreground">Încercarea {s.attempt}.</p>}
                <OutputView result={{ output: s.output, status: s.status, error: s.error }} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
