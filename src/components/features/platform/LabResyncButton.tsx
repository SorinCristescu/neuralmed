"use client";

import * as React from "react";

import { triggerLabScrape } from "@/features/platform/server/databases";

// superAdmin re-scrape for the lab catalogue: all sources + per-source. Fires
// the manual Inngest event; the scrape runs in the background, so the card
// counts update once it finishes (reload after a bit).
type Target = "synevo" | "medlife" | "all";

export function LabResyncButton() {
  const [pending, setPending] = React.useState<Target | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);

  const run = (t: Target) => {
    setPending(t);
    setMsg(null);
    void triggerLabScrape(t)
      .then((r) => setMsg(r.ok ? "Sincronizare pornită." : (r.error ?? "Eroare la pornire.")))
      .catch(() => setMsg("Eroare la pornire."))
      .finally(() => setPending(null));
  };

  const btn = (t: Target, label: string, primary = false) => (
    <button
      type="button"
      onClick={() => run(t)}
      disabled={pending !== null}
      className={
        (primary ? "border bg-primary text-white " : "border ") +
        "px-3 py-1.5 font-mono text-xs uppercase tracking-[0.04em] disabled:opacity-50"
      }
    >
      {pending === t ? "…" : label}
    </button>
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {btn("all", "Sincronizează tot", true)}
      {btn("synevo", "Synevo")}
      {btn("medlife", "MedLife")}
      {msg && <span className="font-mono text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
