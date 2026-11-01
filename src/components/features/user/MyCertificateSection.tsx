"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { AgentWorkstations } from "@/components/features/settings/AgentWorkstations";
import {
  getAgentJobStatus,
  getMyCertificates,
  startCertificateProof,
} from "@/features/agent/server/actions";
import type {
  CertificateOption,
  MyCredential,
} from "@/features/agent/server/core";
import { notify } from "@/lib/toast";

// Profil → Date personale → Certificatul meu (physicians only).
//
// The physician picks their certificate from what the cabinet's workstations
// can see and proves it is theirs: the agent on that workstation shows a
// confirmation, asks for the token PIN, and signs a one-time challenge. Only a
// valid signature makes it the physician's credential (docs/cnas-agent-
// protocol.md §5 prove). Hidden for non-physicians (the action returns null).
//
// Fetched on mount; the (practice) column remounts on cabinet switch.

const ERRORS: Record<string, string> = {
  user_declined: "Ați refuzat confirmarea pe calculator.",
  pin_cancelled: "Introducerea PIN-ului a fost anulată.",
  pin_incorrect:
    "PIN-ul tokenului este greșit. Atenție: după câteva încercări greșite tokenul se blochează.",
  pin_locked:
    "Tokenul este blocat (prea multe PIN-uri greșite). Deblocați-l cu PUK-ul de la furnizor.",
  busy: "Calculatorul este ocupat cu altă operație. Încercați din nou peste un minut.",
  cert_not_found: "Tokenul nu mai este conectat la calculator.",
  offline:
    "Programul NeuralMed nu este pornit pe acel calculator. Porniți-l și încercați din nou.",
  timeout: "Calculatorul nu a răspuns la timp. Încercați din nou.",
  proof_invalid: "Semnătura nu corespunde certificatului.",
  claimed_by_other: "Certificatul este deja conectat de alt medic.",
  device_revoked: "Calculatorul a fost deconectat de administrator.",
};

const STATUS: Record<string, string> = {
  active: "activ",
  expiring: "expiră curând",
  expired: "expirat",
  revoked: "revocat",
  pending: "în așteptare",
};

export function MyCertificateSection() {
  const [data, setData] = React.useState<
    | { options: CertificateOption[]; credentials: MyCredential[] }
    | null
    | undefined
  >(undefined);
  const [proving, setProving] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setData(await getMyCertificates().catch(() => null));
  }, []);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function handleProve(option: CertificateOption) {
    const key = `${option.deviceId}:${option.thumbprint}`;
    setProving(key);
    try {
      const r = await startCertificateProof({
        deviceId: option.deviceId,
        thumbprint: option.thumbprint,
      });
      if (!r.ok) return notify.error(r.error);
      if (!r.delivered) return notify.error(ERRORS.offline);
      notify.warning(
        `Confirmați pe calculatorul „${option.deviceName}” și introduceți PIN-ul tokenului.`,
      );
      // Poll: the physician is at the workstation entering the PIN.
      for (let i = 0; i < 90; i++) {
        await new Promise((res) => setTimeout(res, 2_000));
        const s = await getAgentJobStatus(r.jobId);
        if (!s) return notify.error("Cererea nu mai există.");
        if (s.status === "succeeded") {
          notify.success("Certificatul este conectat la contul dumneavoastră.");
          return void load();
        }
        if (s.status === "failed" || s.status === "expired") {
          return notify.error(
            ERRORS[s.errorCode ?? ""] ?? "Conectarea certificatului a eșuat.",
          );
        }
      }
      notify.error(ERRORS.timeout);
    } finally {
      setProving(null);
    }
  }

  if (!data) return null;
  const claimable = data.options.filter(
    (o) => o.claimedBy !== "other" && !o.expired,
  );

  return (
    <>
      <section className="grid max-w-xl gap-4 border-t border-border-muted pt-6">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Certificatul meu
          </h2>
          <p className="text-sm text-muted-foreground">
            Certificatul calificat cu care semnați rețetele electronice și vă
            conectați la CNAS. Rămâne pe token: NeuralMed nu vede niciodată
            cheia sau PIN-ul.
          </p>
        </div>

        {data.credentials.length > 0 && (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {data.credentials.map((c) => (
              <li key={c.id} className="grid gap-0.5 bg-card p-3">
                <span className="truncate text-sm">
                  {c.subject ?? "Certificat"}
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {STATUS[c.status] ?? c.status}
                  {c.validTo
                    ? ` · valabil până la ${new Date(c.validTo).toLocaleDateString("ro-RO")}`
                    : ""}
                  {c.deviceName ? ` · calculatorul ${c.deviceName}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}

        {claimable.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {data.credentials.length === 0
              ? "Nu se vede niciun certificat. Conectați tokenul la un calculator pe care rulează programul NeuralMed. Dacă nu există încă unul, îl puteți adăuga mai jos, la „Calculatoarele mele”."
              : "Nu există alte certificate disponibile pe calculatoarele cabinetului."}
          </p>
        ) : (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {claimable.map((o) => {
              const key = `${o.deviceId}:${o.thumbprint}`;
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-center gap-3 bg-card p-3"
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate text-sm">
                      {o.subjectCn ?? "Certificat fără nume"}
                    </span>
                    <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                      {o.issuerCn ?? o.provider} · până la{" "}
                      {new Date(o.validTo).toLocaleDateString("ro-RO")} ·
                      calculatorul {o.deviceName}
                      {o.deviceOnline ? "" : " (oprit)"}
                    </span>
                  </span>
                  <NMButton
                    size="sm"
                    variant={o.claimedBy === "mine" ? "ghost" : "primary"}
                    disabled={proving !== null}
                    onClick={() => handleProve(o)}
                    hint={
                      o.claimedBy === "mine"
                        ? "Confirmați din nou, cu PIN-ul tokenului, că certificatul e al dumneavoastră"
                        : "Confirmați cu PIN-ul tokenului că acest certificat e al dumneavoastră"
                    }
                  >
                    {proving === key
                      ? "Se așteaptă PIN-ul…"
                      : o.claimedBy === "mine"
                        ? "Verifică din nou"
                        : "Este al meu"}
                  </NMButton>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {/* Below the certificate: a doctor who is not admin adds their own computer here. */}
      <AgentWorkstations scope="mine" />
    </>
  );
}
