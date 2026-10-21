"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { labPrompt, type LabPrompt } from "@/features/reception-lab/server/labActions";

import { SpeakButton } from "./ReceptionLab";

// Configurare recepție → Prompt: exactly what the model receives on a call
// to Cabinet Test Recepție from a new number — built by the same function the
// real turn uses, so what you read here is what runs.

export function ReceptionPrompt() {
  const [data, setData] = React.useState<LabPrompt | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [source, setSource] = React.useState<"active" | "draft">("active");

  React.useEffect(() => {
    let live = true;
    labPrompt({ source }).then((d) => {
      if (live) setData(d);
    });
    return () => {
      live = false;
    };
  }, [source]);

  async function reload() {
    setLoading(true);
    try {
      setData(await labPrompt({ source }));
    } finally {
      setLoading(false);
    }
  }

  if (!data) {
    return <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Se încarcă promptul…</p>;
  }
  if (!data.ok) return <p className="font-mono text-xs text-amber-600 dark:text-amber-400">{data.message}</p>;

  const words = data.system.split(/\s+/).filter(Boolean).length;
  return (
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="flex min-h-0 flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Promptul de sistem · {words} de cuvinte · pacient nou
          </h2>
          <div className="flex items-center gap-2">
            <select
              aria-label="Configurația afișată"
              value={source}
              onChange={(e) => setSource(e.target.value as "active" | "draft")}
              className="border border-border-muted bg-background px-1 py-1 text-xs"
            >
              <option value="active">versiunea activă</option>
              <option value="draft">ciorna</option>
            </select>
            <NMButton size="sm" variant="ghost" onClick={reload} disabled={loading}>
              Reîncarcă
            </NMButton>
          </div>
        </div>
        <pre className="min-h-0 flex-1 overflow-auto border border-border-muted bg-surface-card p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
          {data.system}
        </pre>
      </section>
      <section className="flex flex-col gap-4">
        <div className="border border-border-muted p-4">
          <h2 className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Salutul rostit de cod (fără model)
          </h2>
          <p className="text-sm">{data.opening}</p>
          <div className="mt-2 font-mono text-[11px]">
            <SpeakButton text={data.opening} />
          </div>
        </div>
        <div className="border border-border-muted p-4">
          <h2 className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Tool-urile modelului ({data.tools.length})
          </h2>
          <ul className="space-y-3">
            {data.tools.map((t) => (
              <li key={t.name}>
                <p className="font-mono text-xs text-primary-strong">{t.name}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{t.description}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
