"use client";

import * as React from "react";

import { triggerMedicinesSync } from "@/features/platform/server/databases";

// superAdmin re-sync for the ANMDMR nomenclator. Fires the manual Inngest
// event; the run is asynchronous, so the source status + anomaly count above
// update once Inngest finishes (reload after a bit).
export function ResyncButton() {
  const [pending, setPending] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);

  const run = () => {
    setPending(true);
    setMsg(null);
    void triggerMedicinesSync()
      .then((r) => setMsg(r.ok ? "Sincronizare pornită." : (r.error ?? "Eroare la pornire.")))
      .catch(() => setMsg("Eroare la pornire."))
      .finally(() => setPending(false));
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className="border bg-primary px-3 py-1.5 font-mono text-xs uppercase tracking-[0.04em] text-white disabled:opacity-50"
      >
        {pending ? "Se pornește…" : "Re-sincronizează"}
      </button>
      {msg && <span className="font-mono text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
