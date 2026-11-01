"use client";

import * as React from "react";

import {
  getSelfServiceWindow,
  saveSelfServiceWindow,
} from "@/features/reception/server/receptionActions";
import { SELF_SERVICE_HOUR_OPTIONS } from "@/features/reception/selfService";
import { notify } from "@/lib/toast";

// Organizație › Recepție: how close to an appointment patients may still move
// or cancel it themselves through the AI front desk on the phone. Closer
// than this, the assistant offers a colleague or takes a message instead.

const label = (h: number) =>
  h === 0 ? "oricând înainte de programare" : `cu cel puțin ${h} ${h === 1 ? "oră" : h < 20 ? "ore" : "de ore"} înainte`;

export function SelfServiceWindowCard() {
  const [state, setState] = React.useState<{ hours: number; canManage: boolean } | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    getSelfServiceWindow()
      .then((s) => {
        if (live) setState(s);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!state) return null;
  const options = [...new Set([...SELF_SERVICE_HOUR_OPTIONS, state.hours])].sort((a, b) => a - b);

  async function change(hours: number) {
    const previous = state?.hours;
    setState((s) => (s ? { ...s, hours } : s));
    setSaving(true);
    try {
      const res = await saveSelfServiceWindow({ hours });
      if (!res.ok) {
        notify.error(res.error);
        setState((s) => (s && previous !== undefined ? { ...s, hours: previous } : s));
        return;
      }
      notify.success("Regula a fost salvată.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="grid gap-3 border border-border-muted bg-card p-6" data-doc="sectiune-modificari-pacient">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Mutări și anulări făcute de pacient
      </h2>
      <p className="text-sm text-muted-foreground">
        Pacienții își pot muta sau anula singuri programarea la telefon, prin Recepția AI, din portalul
        pacientului și din linkul din email, doar dacă mai este destul timp până la ea. Mai aproape de oră,
        asistentul le face legătura cu un coleg sau lasă un mesaj pentru recepție, iar portalul și pagina din
        email le cer să sune la cabinet.
      </p>
      <label className="grid gap-1 text-sm">
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">Se poate</span>
        <select
          value={state.hours}
          disabled={!state.canManage || saving}
          onChange={(e) => change(Number(e.target.value))}
          className="w-fit border border-border-muted bg-background px-2 py-2 text-sm"
        >
          {options.map((h) => (
            <option key={h} value={h}>
              {label(h)}
            </option>
          ))}
        </select>
      </label>
      <p className="font-mono text-[11px] leading-relaxed text-faint">
        Regula privește ora programării existente, nu noua dată cerută.
      </p>
    </section>
  );
}
