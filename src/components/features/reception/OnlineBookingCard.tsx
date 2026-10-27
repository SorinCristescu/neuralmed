"use client";

import * as React from "react";

import { getOnlineBooking, setVisitTypeOnline, type OnlineVisitType } from "@/features/reception/server/receptionActions";
import { notify } from "@/lib/toast";

// Organizație › Recepție › «Programare online» (#87): the visit types a
// patient may book alone, from the patient portal, at a Cabinet where they
// are already a Pacient. Off by default; the administrator ticks them.

export function OnlineBookingCard() {
  const [state, setState] = React.useState<{ types: OnlineVisitType[]; canManage: boolean } | null>(null);
  const [saving, setSaving] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    getOnlineBooking()
      .then((s) => {
        if (live) setState(s);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!state) return null;

  async function toggle(id: string, online: boolean) {
    setState((s) => (s ? { ...s, types: s.types.map((t) => (t.id === id ? { ...t, online } : t)) } : s));
    setSaving(id);
    try {
      const res = await setVisitTypeOnline({ id, online });
      if (!res.ok) {
        notify.error(res.error);
        setState((s) => (s ? { ...s, types: s.types.map((t) => (t.id === id ? { ...t, online: !online } : t)) } : s));
        return;
      }
      notify.success(online ? "Se poate programa online." : "Nu se mai poate programa online.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="grid gap-3 border border-border-muted bg-card p-6" data-doc="sectiune-programare-online">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Programare online</h2>
      <p className="text-sm text-muted-foreground">
        Pacienții cabinetului își pot face singuri o programare din portalul pacientului, la tipurile de vizită bifate
        aici. Aleg medicul și o oră liberă din programul lui, iar programarea apare în calendar cu canalul Portal.
      </p>
      {state.types.length === 0 ? (
        <p className="text-sm text-muted-foreground">Cabinetul nu are încă tipuri de vizită.</p>
      ) : (
        <ul className="grid gap-1.5">
          {state.types.map((t) => (
            <li key={t.id}>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">
                  {t.name}
                  <span className="font-mono text-xs text-muted-foreground"> · {t.durationMin} min</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
                  Se poate programa online
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={t.online}
                    disabled={!state.canManage || saving === t.id}
                    onChange={(e) => void toggle(t.id, e.target.checked)}
                  />
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
