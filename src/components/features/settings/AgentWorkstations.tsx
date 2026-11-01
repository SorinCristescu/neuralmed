"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import {
  createPairingCode,
  getAgentDownloads,
  listAgentDevices,
  refreshAgentInventory,
  revokeAgentDevice,
} from "@/features/agent/server/actions";
import type { DeviceSummary } from "@/features/agent/server/core";
import type { AgentDownload } from "@/features/agent/server/releases";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Setări cabinet → CNAS și semnătură → Calculatoare (admin).
//
// The workstations where the NeuralMed agent is installed: the computers the
// physicians' certificate tokens are plugged into. Admin pairs a new one with
// a one-time code and can disconnect one (lost laptop, staff change).
//
// Fetched on mount; the (practice) column remounts on cabinet switch
// (AGENTS.md).

const PLATFORM: Record<string, string> = {
  windows: "Windows",
  darwin: "macOS",
  linux: "Linux",
};
const PLATFORM_DOWNLOAD: Record<string, string> = {
  "windows-amd64": "Descarcă pentru Windows",
  "darwin-universal": "Descarcă pentru macOS",
};

/**
 * scope "all": Setări → Calculatoare (admin), every computer of the cabinet.
 * scope "mine": Profil → Certificatul meu (physician), only the computers this
 * doctor added, so a non-admin doctor can set up their own office or laptop.
 */
export function AgentWorkstations({
  scope = "all",
}: {
  scope?: "all" | "mine";
}) {
  const [devices, setDevices] = React.useState<
    DeviceSummary[] | null | undefined
  >(undefined);
  const [pairing, setPairing] = React.useState<{
    code: string;
    expiresAt: string;
  } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = React.useState<string | null>(null);
  const [downloads, setDownloads] = React.useState<AgentDownload[] | null>(
    null,
  );

  const load = React.useCallback(async () => {
    setDevices(await listAgentDevices(scope).catch(() => null));
  }, [scope]);

  React.useEffect(() => {
    // setState runs after the await inside `load`; see KioskDevicesCard.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    let live = true;
    void getAgentDownloads()
      .then((d) => live && setDownloads(d))
      .catch(() => live && setDownloads(null));
    return () => {
      live = false;
    };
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
      notify.success("Calculatorul a fost deconectat.");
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
      if (r.delivered)
        notify.success("Calculatorul își actualizează lista de certificate.");
      else
        notify.warning(
          "Programul NeuralMed nu este pornit pe acel calculator. Porniți-l și încercați din nou.",
        );
      setTimeout(() => void load(), 3_000);
    } finally {
      setBusy(null);
    }
  }

  if (devices === undefined) return null;
  if (devices === null) return null;

  const active = devices.filter((d) => d.status === "active");

  return (
    <section
      className={cn(
        "grid gap-4",
        scope === "all"
          ? "border border-border-muted bg-card p-6"
          : "max-w-xl border-t border-border-muted pt-6",
      )}
    >
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          {scope === "all" ? "Calculatoare" : "Calculatoarele mele"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {scope === "all"
            ? "Calculatoarele din cabinet pe care rulează programul NeuralMed și la care sunt conectate tokenurile cu certificatele medicilor."
            : "Calculatorul la care vă conectați tokenul (cel din cabinet sau laptopul dumneavoastră). Îl puteți adăuga singur, fără administrator."}
        </p>
      </div>

      <div className="grid gap-2 border border-border-muted p-4">
        <p className="text-sm">
          <span className="font-medium">1. Instalați programul NeuralMed</span>{" "}
          pe calculatorul la care se conectează tokenul.
        </p>
        {downloads && downloads.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {downloads.map((d) => (
              <a
                key={d.platform}
                href={d.url}
                download={d.fileName}
                className="inline-flex items-center border border-border bg-background px-4 py-2 font-mono text-xs font-medium uppercase tracking-[0.04em] hover:border-primary hover:bg-primary hover:text-white"
              >
                {PLATFORM_DOWNLOAD[d.platform]} · v{d.version}
              </a>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Programul de instalare nu este publicat încă. Reveniți în curând.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Se instalează fără drepturi de administrator, pornește singur la
          deschiderea sesiunii și se actualizează automat. Linkul de descărcare
          expiră în 10 minute.
        </p>
        <p className="text-sm">
          <span className="font-medium">2. Asociați calculatorul:</span> apăsați
          „Adaugă calculator”, apoi, în programul NeuralMed (iconița din bara de
          sus / de lângă ceas), alegeți „Asociază calculatorul…” și introduceți
          codul.
        </p>
      </div>

      {pairing ? (
        <div className="grid gap-2 border border-primary/40 bg-primary/5 p-4">
          <p className="text-sm">
            Pe calculatorul din cabinet, deschideți programul NeuralMed și
            introduceți codul:
          </p>
          <p className="font-mono text-2xl tracking-[0.2em]" aria-live="polite">
            {pairing.code}
          </p>
          <p className="text-xs text-muted-foreground">
            Valabil până la{" "}
            {new Date(pairing.expiresAt).toLocaleTimeString("ro-RO", {
              hour: "2-digit",
              minute: "2-digit",
            })}
            , o singură dată.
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
              hint="Închideți codul; calculatorul apare în listă după ce îl folosește"
            >
              Gata
            </NMButton>
          </div>
        </div>
      ) : (
        <NMButton
          size="sm"
          className="w-fit"
          disabled={busy === "pair"}
          onClick={handlePair}
          hint="Primiți un cod pentru programul de pe calculatorul cu tokenul de semnătură"
        >
          Adaugă calculator
        </NMButton>
      )}

      {devices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Niciun calculator conectat încă.
        </p>
      ) : (
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          {devices.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center gap-3 bg-card p-3"
            >
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  d.status !== "active"
                    ? "bg-border"
                    : d.online
                      ? "bg-success"
                      : "bg-faint",
                )}
              />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate text-sm">
                  {d.name}
                  <span className="sr-only">
                    {d.status !== "active"
                      ? " — deconectat"
                      : d.online
                        ? " — pornit"
                        : " — oprit"}
                  </span>
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {PLATFORM[d.platform] ?? d.platform}
                  {d.agentVersion ? ` · v${d.agentVersion}` : ""}
                  {` · ${d.certificateCount} certificat${d.certificateCount === 1 ? "" : "e"}`}
                  {d.status !== "active"
                    ? " · deconectat"
                    : d.lastSeenAt
                      ? ` · văzut ${new Date(d.lastSeenAt).toLocaleString("ro-RO")}`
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
                    hint="Citiți din nou certificatele de pe calculator"
                  >
                    Reîmprospătează
                  </NMButton>
                  <NMButton
                    size="sm"
                    variant={confirmRevoke === d.id ? "danger" : "ghost"}
                    disabled={busy === d.id}
                    onClick={() => handleRevoke(d.id)}
                    onBlur={() =>
                      setConfirmRevoke((c) => (c === d.id ? null : c))
                    }
                    hint={
                      confirmRevoke === d.id
                        ? "Apăsați din nou: calculatorul nu mai poate semna pentru cabinet"
                        : "Calculatorul nu mai poate semna; vi se cere confirmarea"
                    }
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
          Deconectarea oprește calculatorul în cel mult un minut. Certificatele
          rămân înregistrate și se pot reconecta de pe alt calculator.
          {scope === "mine"
            ? " Administratorul cabinetului vede și poate deconecta și el aceste calculatoare."
            : ""}
        </p>
      )}
    </section>
  );
}
