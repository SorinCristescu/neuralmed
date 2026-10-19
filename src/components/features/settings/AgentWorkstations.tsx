"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import {
  createPairingCode,
  listAgentDevices,
  refreshAgentInventory,
  revokeAgentDevice,
} from "@/features/agent/server/actions";
import type { DeviceSummary } from "@/features/agent/server/core";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Setări cabinet → CNAS și semnătură → Stații de lucru (admin).
//
// The workstations where the NeuralMed agent is installed: the computers the
// physicians' certificate tokens are plugged into. Admin pairs a new one with
// a one-time code and can disconnect one (lost laptop, staff change).
//
// Fetched on mount; the (practice) column remounts on cabinet switch
// (AGENTS.md).

const PLATFORM: Record<string, string> = { windows: "Windows", darwin: "macOS", linux: "Linux" };

export function AgentWorkstations() {
  const [devices, setDevices] = React.useState<DeviceSummary[] | null | undefined>(undefined);
  const [pairing, setPairing] = React.useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setDevices(await listAgentDevices().catch(() => null));
  }, []);

  React.useEffect(() => {
    // setState runs after the await inside `load`; see KioskDevicesCard.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function handlePair() {
    setBusy("pair");
    try {
      const r = await createPairingCode();
      if (!r.ok) return notify.error(r.error);
      setPairing({ code: r.code, expiresAt: r.expiresAt });
    } finally {
      setBusy(null);
    }
  }

  async function handleRevoke(id: string) {
    if (confirmRevoke !== id) {
      setConfirmRevoke(id);
      return;
    }
    setBusy(id);
    try {
      const r = await revokeAgentDevice(id);
      if (!r.ok) return notify.error(r.error);
      notify.success("Stația a fost deconectată.");
      setConfirmRevoke(null);
      void load();
    } finally {
      setBusy(null);
    }
  }

  async function handleRefresh(id: string) {
    setBusy(id);
    try {
      const r = await refreshAgentInventory(id);
      if (!r.ok) return notify.error(r.error);
      if (r.delivered) notify.success("Stația își actualizează lista de certificate.");
      else notify.warning("Stația nu este pornită. Porniți programul NeuralMed pe acel calculator.");
      setTimeout(() => void load(), 3_000);
    } finally {
      setBusy(null);
    }
  }

  if (devices === undefined) return null;
  if (devices === null) return null;

  const active = devices.filter((d) => d.status === "active");

  return (
    <section className="grid gap-4 border border-border-muted bg-card p-6">
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Stații de lucru
        </h2>
        <p className="text-sm text-muted-foreground">
          Calculatoarele din cabinet pe care rulează programul NeuralMed și la care sunt conectate
          tokenurile cu certificatele medicilor.
        </p>
      </div>

      {pairing ? (
        <div className="grid gap-2 border border-primary/40 bg-primary/5 p-4">
          <p className="text-sm">
            Pe calculatorul din cabinet, deschideți programul NeuralMed și introduceți codul:
          </p>
          <p className="font-mono text-2xl tracking-[0.2em]" aria-live="polite">
            {pairing.code}
          </p>
          <p className="text-xs text-muted-foreground">
            Valabil până la{" "}
            {new Date(pairing.expiresAt).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" })},
            o singură dată.
          </p>
          <div className="flex gap-2">
            <NMButton
              size="sm"
              variant="ghost"
              className="w-fit"
              onClick={() => {
                setPairing(null);
                void load();
              }}
            >
              Gata
            </NMButton>
          </div>
        </div>
      ) : (
        <NMButton size="sm" className="w-fit" disabled={busy === "pair"} onClick={handlePair}>
          Adaugă stație
        </NMButton>
      )}

      {devices.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nicio stație conectată încă.</p>
      ) : (
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          {devices.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 bg-card p-3">
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  d.status !== "active" ? "bg-border" : d.online ? "bg-success" : "bg-faint",
                )}
              />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate text-sm">
                  {d.name}
                  <span className="sr-only">
                    {d.status !== "active" ? " — deconectată" : d.online ? " — pornită" : " — oprită"}
                  </span>
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {PLATFORM[d.platform] ?? d.platform}
                  {d.agentVersion ? ` · v${d.agentVersion}` : ""}
                  {` · ${d.certificateCount} certificat${d.certificateCount === 1 ? "" : "e"}`}
                  {d.status !== "active"
                    ? " · deconectată"
                    : d.lastSeenAt
                      ? ` · văzută ${new Date(d.lastSeenAt).toLocaleString("ro-RO")}`
                      : ""}
                </span>
              </span>
              {d.status === "active" && (
                <span className="flex gap-2">
                  <NMButton
                    size="sm"
                    variant="ghost"
                    disabled={busy === d.id}
                    onClick={() => handleRefresh(d.id)}
                  >
                    Reîmprospătează
                  </NMButton>
                  <NMButton
                    size="sm"
                    variant={confirmRevoke === d.id ? "danger" : "ghost"}
                    disabled={busy === d.id}
                    onClick={() => handleRevoke(d.id)}
                    onBlur={() => setConfirmRevoke((c) => (c === d.id ? null : c))}
                  >
                    {confirmRevoke === d.id ? "Confirmați" : "Deconectează"}
                  </NMButton>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {active.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Deconectarea oprește stația în cel mult un minut. Certificatele medicilor rămân înregistrate;
          se pot reconecta de pe altă stație.
        </p>
      )}
    </section>
  );
}
