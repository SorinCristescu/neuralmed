"use client";

import * as React from "react";

import { searchMedicines } from "@/features/medicines/server/search";
import type { MedicineHit } from "@/features/medicines/search-grouping";
import Link from "next/link";

import { AddToVisitForm } from "@/components/features/medicines/AddToVisitForm";
import { RcpPanel } from "@/components/features/medicines/RcpPanel";
import { Hint } from "@/components/ui/hint";

// Clinical browse list over the medicines nomenclator (M2a databases
// relocation, Task 4): search + expandable RCP detail only. The sync-status /
// anomaly-queue operator admin lives exclusively on /platform/databases now.

/** The visit „Adaugă la pacient” writes to (/medications?visit=, #179). */
export type BrowserTarget = { visitId: string; patientName: string };

export function MedicineBrowser({ target }: { target?: BrowserTarget }) {
  const [q, setQ] = React.useState("");
  const [addingCim, setAddingCim] = React.useState<string | null>(null);
  const [added, setAdded] = React.useState<Set<string>>(new Set());
  const [hits, setHits] = React.useState<MedicineHit[]>([]);
  const [openCim, setOpenCim] = React.useState<string | null>(null);
  const seq = React.useRef(0);

  React.useEffect(() => {
    const mine = ++seq.current;
    const trimmed = q.trim();
    const t = setTimeout(() => {
      if (trimmed.length < 2) {
        setHits([]);
        return;
      }
      void searchMedicines({ q: trimmed })
        .then((result) => {
          if (mine !== seq.current) return; // stale response
          setHits(result.ok ? result.data.hits : []);
        })
        .catch(() => undefined);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Caută medicament sau substanță…"
        aria-label="Caută medicament sau substanță"
        className="h-9 w-full max-w-md rounded-md border border-input bg-transparent px-3 text-sm"
      />
      <ul className="grid gap-2">
        {hits.map((h) => (
          <li key={h.cimCode} className="border bg-card p-3">
            <Hint
              text={openCim === h.cimCode ? "Ascunde detaliile" : "Arată informațiile oficiale ale medicamentului"}
              align="start"
            >
              <button
                type="button"
                className="flex w-full flex-col items-start text-left"
                onClick={() => setOpenCim(openCim === h.cimCode ? null : h.cimCode)}
              >
                <span className="text-sm font-medium">{h.commercialName}</span>
                <span className="text-xs text-muted-foreground">
                  {[h.dci, h.pharmForm].filter(Boolean).join(" · ")}
                </span>
              </button>
            </Hint>
            {target &&
              (added.has(h.cimCode) ? (
                <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.04em] text-success">
                  Adăugat în vizită ·{" "}
                  <Link href={`/visits/${target.visitId}`} className="underline underline-offset-4">
                    înapoi la consultație
                  </Link>
                </p>
              ) : addingCim === h.cimCode ? (
                <div className="mt-3">
                  <AddToVisitForm
                    visitId={target.visitId}
                    cimCode={h.cimCode}
                    drug={h.commercialName}
                    onAdded={() => {
                      setAdded((prev) => new Set(prev).add(h.cimCode));
                      setAddingCim(null);
                    }}
                    onCancel={() => setAddingCim(null)}
                  />
                </div>
              ) : (
                <Hint text={`Medicamentul intră în consultația pacientului ${target.patientName}`} align="start">
                  <button
                    type="button"
                    onClick={() => setAddingCim(h.cimCode)}
                    className="mt-2 font-mono text-[11px] uppercase tracking-[0.04em] text-primary underline-offset-4 hover:underline"
                  >
                    + Adaugă la pacient
                  </button>
                </Hint>
              ))}
            {openCim === h.cimCode && (
              <div className="mt-3">
                <RcpPanel cimCode={h.cimCode} drug={h.commercialName} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
