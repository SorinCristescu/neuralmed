"use client";

import * as React from "react";

import {
  addLabResult,
  confirmLabResult,
  searchLabTests,
} from "@/features/lab/server/actions";
import type { LabResultView } from "@/features/lab/server/results";
import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Lab results on the patient record (W2 + TASK-094). Entry is manual v1;
// each value is confirmed INDIVIDUALLY (🔴), and the patient-availability
// nudge is an explicit checkbox on the confirm — nothing fires on save.
// Deliberately absent: any normal/abnormal styling — the range is shown
// exactly as the issuing lab printed it, judgment stays with the physician.

export function LabResultsPanel({
  patientId,
  initialResults,
}: {
  patientId: string;
  initialResults: LabResultView[];
}) {
  const [results, setResults] = React.useState(initialResults);
  const [adding, setAdding] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notifyOnConfirm, setNotifyOnConfirm] = React.useState(true);

  const [form, setForm] = React.useState({
    labTestRef: null as string | null,
    testName: "",
    performedByLab: "",
    collectedAt: new Date().toISOString().slice(0, 10),
    valueText: "",
    unit: "",
    referenceRange: "",
  });
  const [hits, setHits] = React.useState<
    { id: string; name: string; category: string | null }[]
  >([]);

  async function handleSearch(q: string) {
    setForm((f) => ({ ...f, testName: q, labTestRef: null }));
    if (q.trim().length < 2) return setHits([]);
    const result = await searchLabTests({ q });
    setHits(result.ok ? result.hits : []);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await addLabResult({
        patientId,
        labTestRef: form.labTestRef,
        testName: form.testName,
        performedByLab: form.performedByLab,
        collectedAt: form.collectedAt,
        valueText: form.valueText,
        unit: form.unit || null,
        referenceRange: form.referenceRange || null,
        note: null,
      });
      if (!result.ok) return void notify.error(result.error.message);
      setResults([
        {
          id: result.data.resultId,
          testName: form.testName,
          performedByLab: form.performedByLab,
          collectedAt: form.collectedAt,
          valueText: form.valueText,
          unit: form.unit || null,
          referenceRange: form.referenceRange || null,
          note: null,
          status: "draft",
          confirmedAt: null,
        },
        ...results,
      ]);
      setForm({
        labTestRef: null,
        testName: "",
        performedByLab: form.performedByLab,
        collectedAt: form.collectedAt,
        valueText: "",
        unit: "",
        referenceRange: "",
      });
      setHits([]);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await confirmLabResult({
        resultId: id,
        notifyPatient: notifyOnConfirm,
      });
      if (!result.ok) return void notify.error(result.error.message);
      setResults(
        results.map((r) =>
          r.id === id
            ? { ...r, status: "confirmed", confirmedAt: new Date().toISOString() }
            : r,
        ),
      );
      if (result.data.notified) {
        notify.success("Rezultat confirmat — pacientul a fost anunțat.");
      } else {
        notify.success("Rezultat confirmat.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-4 border border-border-muted bg-card p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Analize de laborator
          </h2>
          <p className="text-sm text-muted-foreground">
            Valorile și intervalele de referință se înregistrează exact cum
            apar pe buletinul laboratorului. Confirmarea fiecărei valori vă
            aparține.
          </p>
        </div>
        <NMButton size="sm" variant="ghost" onClick={() => setAdding(!adding)}>
          {adding ? "Închide" : "Adaugă rezultat"}
        </NMButton>
      </div>

      {adding && (
        <form onSubmit={handleAdd} className="grid gap-3 border border-border-muted p-4">
          <div className="relative grid gap-1">
            <NMLabel htmlFor="lab-test">Analiza (caută în catalog sau scrie liber)</NMLabel>
            <NMInput
              id="lab-test"
              value={form.testName}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="ex.: Hemoleucogramă"
              autoComplete="off"
            />
            {hits.length > 0 && (
              <ul className="absolute top-full z-10 mt-1 w-full border border-border bg-card shadow-sm">
                {hits.map((hit) => (
                  <li key={hit.id}>
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-left text-sm hover:bg-primary hover:text-white"
                      onClick={() => {
                        setForm((f) => ({
                          ...f,
                          labTestRef: hit.id,
                          testName: hit.name,
                        }));
                        setHits([]);
                      }}
                    >
                      {hit.name}
                      {hit.category && (
                        <span className="text-xs opacity-70"> · {hit.category}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <NMLabel htmlFor="lab-lab">Laboratorul emitent</NMLabel>
              <NMInput
                id="lab-lab"
                value={form.performedByLab}
                onChange={(e) => setForm({ ...form, performedByLab: e.target.value })}
                placeholder="ex.: Synevo"
              />
            </div>
            <div className="grid gap-1">
              <NMLabel htmlFor="lab-date">Data recoltării</NMLabel>
              <NMInput
                id="lab-date"
                type="date"
                value={form.collectedAt}
                onChange={(e) => setForm({ ...form, collectedAt: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <NMLabel htmlFor="lab-value">Valoare (ca pe buletin)</NMLabel>
              <NMInput
                id="lab-value"
                value={form.valueText}
                onChange={(e) => setForm({ ...form, valueText: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <NMLabel htmlFor="lab-unit">Unitate</NMLabel>
              <NMInput
                id="lab-unit"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="ex.: mg/dL"
              />
            </div>
            <div className="grid gap-1 sm:col-span-2">
              <NMLabel htmlFor="lab-range">
                Interval de referință (exact cum îl dă laboratorul)
              </NMLabel>
              <NMInput
                id="lab-range"
                value={form.referenceRange}
                onChange={(e) => setForm({ ...form, referenceRange: e.target.value })}
                placeholder="ex.: 4.0 – 10.0"
              />
            </div>
          </div>
          <div>
            <NMButton
              type="submit"
              disabled={busy || !form.testName.trim() || !form.valueText.trim() || form.performedByLab.trim().length < 2}
            >
              {busy ? "Se salvează…" : "Salvează ca schiță"}
            </NMButton>
          </div>
        </form>
      )}

      {results.length === 0 ? (
        <p className="text-sm text-faint">
          Niciun rezultat înregistrat — apar aici după prima introducere.
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={notifyOnConfirm}
              onChange={(e) => setNotifyOnConfirm(e.target.checked)}
            />
            La confirmare, anunță pacientul pe WhatsApp că rezultatele sunt
            disponibile (fără valori — doar disponibilitatea).
          </label>
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {results.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 bg-card p-3">
                <div className="grid gap-0.5">
                  <p className="text-sm">
                    {r.testName}:{" "}
                    <span className="font-medium">
                      {r.valueText}
                      {r.unit ? ` ${r.unit}` : ""}
                    </span>
                    {r.referenceRange && (
                      <span className="text-muted-foreground">
                        {" "}
                        (referință: {r.referenceRange})
                      </span>
                    )}
                  </p>
                  <p className="font-mono text-[11px] text-faint">
                    {r.collectedAt} · {r.performedByLab}
                  </p>
                </div>
                {r.status === "draft" ? (
                  <NMButton size="sm" onClick={() => handleConfirm(r.id)} disabled={busy}>
                    Confirmă valoarea
                  </NMButton>
                ) : (
                  <span className="font-mono text-[11px] uppercase text-muted-foreground">
                    confirmat
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
