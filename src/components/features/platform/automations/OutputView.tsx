"use client";

import * as React from "react";

import { NMLabel } from "@/components/nm/input";
import type { Item, NodeResult } from "@/features/workflows/types";

import { STATUS_LABEL } from "./catalog";

// Items a step produced, per output port: a table of the first 50, or JSON.
export function OutputView({ result }: { result: { output: NodeResult | null; status?: string; error?: string | null } }) {
  const ports = Object.keys(result.output ?? {});
  const [port, setPort] = React.useState(ports.includes("main") ? "main" : ports[0]);
  const [asJson, setAsJson] = React.useState(false);
  const items: Item[] = (port && result.output?.[port]) || [];
  const columns = [...new Set(items.slice(0, 20).flatMap((i) => Object.keys(i)))].slice(0, 12);

  return (
    <section className="grid gap-2 border-t border-border-muted pt-4">
      <div className="flex items-center justify-between gap-2">
        <NMLabel>
          Rezultat{result.status ? ` · ${STATUS_LABEL[result.status] ?? result.status}` : ""} · {items.length} elemente
        </NMLabel>
        <button type="button" className="font-mono text-[11px] uppercase text-primary" onClick={() => setAsJson((v) => !v)}>
          {asJson ? "Tabel" : "JSON"}
        </button>
      </div>
      {result.error && <p className="border border-destructive bg-danger-soft p-2 font-mono text-xs">{result.error}</p>}
      {ports.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {ports.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPort(p)}
              className={`border px-2 py-0.5 font-mono text-[11px] uppercase ${p === port ? "border-primary bg-primary text-white" : "border-border"}`}
            >
              {p} · {result.output?.[p]?.length ?? 0}
            </button>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <p className="border border-dashed border-border-muted p-4 text-center font-mono text-[11px] uppercase text-faint">Niciun element</p>
      ) : asJson ? (
        <pre className="max-h-80 overflow-auto bg-surface-card p-2 font-mono text-[11px]">{JSON.stringify(items.slice(0, 50), null, 2)}</pre>
      ) : (
        <div className="max-h-80 overflow-auto border border-border-muted">
          <table className="w-full font-mono text-[11px]">
            <thead className="sticky top-0 bg-surface-card">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="px-2 py-1 text-left font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.slice(0, 50).map((it, i) => (
                <tr key={i} className="border-t border-border-muted">
                  {columns.map((c) => (
                    <td key={c} className="max-w-40 truncate px-2 py-1" title={display(it[c])}>
                      {display(it[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 50 && <p className="font-mono text-[11px] text-muted-foreground">Primele 50 din {items.length}.</p>}
    </section>
  );
}

function display(v: unknown): string {
  if (v === undefined || v === null) return "";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}
