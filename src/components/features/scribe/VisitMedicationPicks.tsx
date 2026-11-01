"use client";

import * as React from "react";
import Link from "next/link";
import { X } from "lucide-react";

import { MedicineCombobox, type MedicineSelection } from "@/components/features/scribe/MedicineCombobox";
import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import { addVisitPick, removeVisitPick } from "@/features/scribe/server/actions";
import type { VisitPick } from "@/features/scribe/server/visit-picks";
import { notify } from "@/lib/toast";

// „Caută medicament” while recording (7.13 b, #179). The physician saves a
// medicine on the visit as they speak; it survives a reload and joins the
// scribe's extraction in the draft, once, where it is reviewed like any line.
export function VisitMedicationPicks({ visitId, initialPicks }: { visitId: string; initialPicks: VisitPick[] }) {
  const [picks, setPicks] = React.useState(initialPicks);
  const [selection, setSelection] = React.useState<MedicineSelection | null>(null);
  const [dose, setDose] = React.useState("");
  const [frequency, setFrequency] = React.useState("");
  const [duration, setDuration] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // Remounts the combobox to clear its query after a save.
  const [round, setRound] = React.useState(0);

  async function save() {
    if (!selection || busy) return;
    setBusy(true);
    try {
      const result = await addVisitPick({
        visitId,
        line: {
          drug: selection.drug,
          cimCode: selection.cimCode,
          dose: dose.trim() || null,
          frequency: frequency.trim() || null,
          duration: duration.trim() || null,
        },
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setPicks(result.data.picks);
      setSelection(null);
      setDose("");
      setFrequency("");
      setDuration("");
      setRound((r) => r + 1);
    } catch {
      notify.error("Medicamentul nu a fost salvat — reîncercați.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(pickId: string) {
    setBusy(true);
    try {
      const result = await removeVisitPick({ visitId, pickId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setPicks(result.data.picks);
    } catch {
      notify.error("Medicamentul nu a fost scos — reîncercați.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-3 border border-border-muted p-4" aria-labelledby="picks-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="picks-title" className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Caută medicament
        </h2>
        <Hint text="Nomenclatorul complet, cu informațiile oficiale (RCP)">
          <Link
            href={`/medications?visit=${visitId}`}
            className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground underline-offset-4 hover:underline"
          >
            Deschide nomenclatorul
          </Link>
        </Hint>
      </div>
      <p className="text-sm text-muted-foreground">
        Medicamentele salvate aici intră în schița notei, alături de cele găsite de scrib, fără dubluri. Le
        verificați la revizuire.
      </p>

      <div className="grid gap-2">
        <MedicineCombobox key={round} onPick={setSelection} />
        {selection && (
          <>
            <p className="text-[11px] text-success">
              {selection.drug} · CIM {selection.cimCode}
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <NMInput aria-label="Doză" placeholder="Doză (ex. 50 mg)" value={dose} onChange={(e) => setDose(e.target.value)} />
              <NMInput
                aria-label="Frecvență"
                placeholder="Frecvență"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
              />
              <NMInput
                aria-label="Durată"
                placeholder="Durată"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <NMButton size="sm" disabled={busy} onClick={() => void save()} hint="Medicamentul rămâne salvat pe consultație">
                Salvează medicamentul
              </NMButton>
              <NMButton
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setSelection(null);
                  setRound((r) => r + 1);
                }}
                hint="Renunțați la medicamentul ales"
              >
                Renunță
              </NMButton>
            </div>
          </>
        )}
      </div>

      {picks.length > 0 && (
        <ul className="grid gap-1.5">
          {picks.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 border-b border-dashed border-border-muted pb-1.5">
              <p className="text-sm font-medium">
                {p.drug}
                <span className="ml-2 font-normal text-muted-foreground">
                  {[p.dose, p.frequency, p.duration].filter(Boolean).join(" · ") || "fără detalii de dozaj"}
                </span>
              </p>
              <Hint text="Scoateți medicamentul din consultație" side="left">
                <button
                  type="button"
                  aria-label={`Scoate ${p.drug}`}
                  disabled={busy}
                  onClick={() => void remove(p.id)}
                  className="inline-flex text-muted-foreground transition-colors duration-150 hover:text-destructive disabled:opacity-50"
                >
                  <X className="size-4" />
                </button>
              </Hint>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
