"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import { addMedicineToVisit } from "@/features/scribe/server/actions";
import { notify } from "@/lib/toast";

// /medications?visit= › „Adaugă la pacient” (7.13, #179): the dosage of one
// nomenclator medicine, and whether it also enters the current medication.
export function AddToVisitForm({
  visitId,
  cimCode,
  drug,
  onAdded,
  onCancel,
}: {
  visitId: string;
  cimCode: string;
  drug: string;
  onAdded: () => void;
  onCancel: () => void;
}) {
  const [dose, setDose] = React.useState("");
  const [frequency, setFrequency] = React.useState("");
  const [duration, setDuration] = React.useState("");
  const [alsoCurrent, setAlsoCurrent] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    try {
      const result = await addMedicineToVisit({
        visitId,
        line: {
          drug,
          cimCode,
          dose: dose.trim() || null,
          frequency: frequency.trim() || null,
          duration: duration.trim() || null,
        },
        alsoCurrent,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      const current = result.data.current;
      notify.success(
        alsoCurrent && !current
          ? `${drug} este în vizită; medicația curentă nu a putut fi actualizată.`
          : alsoCurrent
            ? `${drug} este în vizită și în medicația curentă.`
            : `${drug} este în vizită.`,
      );
      onAdded();
    } catch {
      notify.error("Medicamentul nu a fost adăugat — reîncercați.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-2 border-t border-dashed border-border-muted pt-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <NMInput aria-label="Doză" placeholder="Doză (ex. 50 mg)" value={dose} onChange={(e) => setDose(e.target.value)} />
        <NMInput
          aria-label="Frecvență"
          placeholder="Frecvență"
          value={frequency}
          onChange={(e) => setFrequency(e.target.value)}
        />
        <NMInput aria-label="Durată" placeholder="Durată" value={duration} onChange={(e) => setDuration(e.target.value)} />
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-3.5 accent-primary"
          checked={alsoCurrent}
          onChange={(e) => setAlsoCurrent(e.target.checked)}
        />
        Adaugă și la medicația curentă
      </label>
      <div className="flex gap-2">
        <NMButton size="sm" disabled={saving} onClick={() => void save()} hint="Medicamentul intră în consultație">
          Adaugă în vizită
        </NMButton>
        <NMButton size="sm" variant="ghost" disabled={saving} onClick={onCancel} hint="Închideți fără să adăugați">
          Renunță
        </NMButton>
      </div>
    </div>
  );
}
