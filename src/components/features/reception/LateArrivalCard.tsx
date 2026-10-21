"use client";

import * as React from "react";

import { getLateTolerance, saveLateTolerance } from "@/features/reception/server/receptionActions";
import { LATE_MINUTE_OPTIONS } from "@/features/reception/callMessages";
import { notify } from "@/lib/toast";

// Organizație › Recepție: a patient who calls to say they are late. Up to the
// chosen minutes the phone receptionist only announces it to the cabinet;
// beyond, it tells the patient a colleague will call back to decide whether
// the doctor can still see them, and the task is marked urgent.

export function LateArrivalCard() {
  const [state, setState] = React.useState<{ minutes: number; canManage: boolean } | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    getLateTolerance()
      .then((s) => {
        if (live) setState(s);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!state) return null;
  const options = [...new Set([...LATE_MINUTE_OPTIONS, state.minutes])].sort((a, b) => a - b);

  async function change(minutes: number) {
    const previous = state?.minutes;
    setState((s) => (s ? { ...s, minutes } : s));
    setSaving(true);
    try {
      const res = await saveLateTolerance({ minutes });
      if (!res.ok) {
        notify.error(res.error);
        setState((s) => (s && previous !== undefined ? { ...s, minutes: previous } : s));
        return;
      }
      notify.success("Regula a fost salvată.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="grid gap-3 border border-border-muted bg-card p-6" data-doc="sectiune-intarzieri">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Întârzieri anunțate la telefon
      </h2>
      <p className="text-sm text-muted-foreground">
        Când un pacient sună să spună că întârzie, asistentul vă anunță printr-o sarcină. Peste limita de mai jos,
        sarcina e urgentă, iar pacientul află că un coleg îl sună să-i spună dacă medicul îl mai poate primi.
      </p>
      <label className="grid gap-1 text-sm">
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">Doar anunțate până la</span>
        <select
          value={state.minutes}
          disabled={!state.canManage || saving}
          onChange={(e) => change(Number(e.target.value))}
          className="w-fit border border-border-muted bg-background px-2 py-2 text-sm"
        >
          {options.map((m) => (
            <option key={m} value={m}>
              {m} minute
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
