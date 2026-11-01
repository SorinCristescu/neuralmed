"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { NMSwitch } from "@/components/nm/switch";
import { AgentWorkstations } from "@/components/features/settings/AgentWorkstations";
import { CNAS_CONTRACT_TYPES, type CnasDetails } from "@/features/cnas/details";
import {
  getCnasSettings,
  saveCnasSettings,
  type CnasSettings,
} from "@/features/cnas/server/settings";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Setări cabinet → CNAS și semnătură (admin).
//
// Two jobs: edit the CNAS contract data (until now reachable only from the
// onboarding wizard), and show plainly what the cabinet still needs before it
// can report, prescribe electronically and sign — so nobody discovers a
// missing parafă or certificate at the moment a patient is waiting.
//
// Fetched on mount; the (practice) column remounts on cabinet switch
// (AGENTS.md), so the state below always belongs to the current cabinet.

const PROVIDER_LABELS: Record<string, string> = {
  certsign: "certSIGN",
  digisign: "DigiSign",
  transsped: "Trans Sped",
  alfasign: "AlfaSign",
  certdigital: "CertDigital",
  sts: "STS",
  other: "Alt furnizor",
  manual: "Fără certificat",
};

export function CnasSigningSettings() {
  const [settings, setSettings] = React.useState<CnasSettings | null | undefined>(undefined);
  const [contracted, setContracted] = React.useState(false);
  const [details, setDetails] = React.useState<CnasDetails | null>(null);
  const [pending, setPending] = React.useState(false);

  const load = React.useCallback(async () => {
    const s = await getCnasSettings().catch(() => null);
    setSettings(s);
    if (s) {
      setContracted(s.contracted);
      setDetails(s.details);
    }
  }, []);

  React.useEffect(() => {
    // setState runs after the await inside `load`; see KioskDevicesCard.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (settings === undefined) {
    return <p className="text-sm text-muted-foreground">Se încarcă…</p>;
  }
  if (settings === null || !details) {
    return (
      <p className="text-sm text-muted-foreground">
        Doar administratorul cabinetului vede setările CNAS.
      </p>
    );
  }

  const set = <K extends keyof CnasDetails>(key: K, value: CnasDetails[K]) =>
    setDetails((d) => (d ? { ...d, [key]: value } : d));

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!details || pending) return;
    setPending(true);
    try {
      const r = await saveCnasSettings({ contracted, details });
      if (!r.ok) {
        notify.error(r.error);
        return;
      }
      notify.success("Datele CNAS au fost salvate.");
      void load();
    } finally {
      setPending(false);
    }
  }

  const contractComplete =
    settings.contracted &&
    Boolean(settings.details.cui && settings.details.casCode && settings.details.contractNumber && settings.details.contractType);
  const missingParafa = settings.physicians.filter((p) => !p.parafa);
  const activeCredentials = settings.credentials.filter((c) =>
    ["active", "expiring"].includes(c.status),
  );
  const withCertificate = new Set(activeCredentials.map((c) => c.memberId));
  const missingCertificate = settings.physicians.filter((p) => !withCertificate.has(p.id));

  return (
    <div className="grid max-w-3xl gap-6">
      <section className="grid gap-4 border border-border-muted bg-card p-6">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Pregătire pentru CNAS
          </h2>
          <p className="text-sm text-muted-foreground">
            Ce mai trebuie ca acest cabinet să poată raporta, prescrie electronic și semna.
          </p>
        </div>
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          <ReadinessItem
            done={contractComplete}
            title="Date contract CNAS"
            detail={
              contractComplete
                ? `CUI ${settings.details.cui} · CAS ${settings.details.casCode} · contract ${settings.details.contractNumber}`
                : "Completați CUI-ul, casa de asigurări, numărul și tipul contractului mai jos."
            }
          />
          <ReadinessItem
            done={settings.physicians.length > 0 && missingParafa.length === 0}
            title="Cod de parafă pentru fiecare medic"
            detail={
              settings.physicians.length === 0
                ? "Nu există medici în cabinet."
                : missingParafa.length === 0
                  ? "Toți medicii au parafa completată."
                  : `Lipsește la: ${missingParafa.map((p) => p.name).join(", ")}. Fiecare medic o completează în Profil → Date personale.`
            }
          />
          <ReadinessItem
            done={settings.physicians.length > 0 && missingCertificate.length === 0}
            title="Certificat calificat pentru fiecare medic"
            detail={
              missingCertificate.length === 0 && settings.physicians.length > 0
                ? "Toți medicii și-au conectat certificatul."
                : `Fiecare medic cu contract CNAS are nevoie de un certificat calificat (token sau token virtual), înregistrat la casa de asigurări pe CUI-ul cabinetului. Medicul îl conectează din Profil → Certificatul meu, cu tokenul pus într-unul din calculatoarele de mai jos.${missingCertificate.length ? ` Lipsește la: ${missingCertificate.map((p) => p.name).join(", ")}.` : ""}`
            }
          />
          <ReadinessItem
            done={false}
            title="Cheia de activare de la casa de asigurări"
            detail="Seria de licență primită de la CAS pentru software-ul NeuralMed. Se introduce în programul de pe calculatorul din cabinet, nu se păstrează în aplicație."
          />
        </ul>
      </section>

      <section className="grid gap-4 border border-border-muted bg-card p-6">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Contract CNAS
          </h2>
        </div>
        <form onSubmit={handleSave} className="grid gap-4">
          <label className="flex items-center gap-3 text-sm">
            <NMSwitch checked={contracted} onCheckedChange={setContracted} aria-label="Cabinet în contract cu CNAS" data-doc="contract-cnas" />
            Cabinetul are contract cu casa de asigurări
          </label>

          {contracted && (
            <div className="grid gap-3 sm:grid-cols-2">
              <NMField label="CUI" htmlFor="cnas-cui">
                <NMInput
                  id="cnas-cui"
                  value={details.cui}
                  onChange={(e) => set("cui", e.target.value)}
                  placeholder="ex.: 12345678"
                  inputMode="numeric"
                />
              </NMField>
              <NMField label="Cod casă de asigurări" htmlFor="cnas-cas" hint="ex.: CJ, B, AOPSNAJ">
                <NMInput
                  id="cnas-cas"
                  value={details.casCode}
                  onChange={(e) => set("casCode", e.target.value.toUpperCase())}
                  maxLength={10}
                  className="font-mono uppercase"
                />
              </NMField>
              <NMField label="Număr contract" htmlFor="cnas-contract">
                <NMInput
                  id="cnas-contract"
                  value={details.contractNumber}
                  onChange={(e) => set("contractNumber", e.target.value)}
                />
              </NMField>
              <NMField label="Tip contract" htmlFor="cnas-type">
                <NMSelect
                  value={details.contractType || undefined}
                  onValueChange={(v) => set("contractType", v)}
                >
                  <NMSelectTrigger id="cnas-type">
                    <NMSelectValue placeholder="Alegeți tipul" />
                  </NMSelectTrigger>
                  <NMSelectContent>
                    {CNAS_CONTRACT_TYPES.map((t) => (
                      <NMSelectItem key={t.value} value={t.value}>
                        {t.label}
                      </NMSelectItem>
                    ))}
                  </NMSelectContent>
                </NMSelect>
              </NMField>
              <NMField
                label="Mediu CNAS"
                htmlFor="cnas-env"
                hint="Rămâneți pe Test până când certificatele sunt înregistrate în producție."
              >
                <NMSelect
                  value={details.environment}
                  onValueChange={(v) => set("environment", v as CnasDetails["environment"])}
                >
                  <NMSelectTrigger id="cnas-env">
                    <NMSelectValue />
                  </NMSelectTrigger>
                  <NMSelectContent>
                    <NMSelectItem value="test">Test</NMSelectItem>
                    <NMSelectItem value="prod">Producție</NMSelectItem>
                  </NMSelectContent>
                </NMSelect>
              </NMField>
            </div>
          )}

          <div>
            <NMButton
              type="submit"
              size="sm"
              disabled={pending}
              className="w-fit"
              data-doc="salveaza-cnas"
              hint="Datele contractului se folosesc la raportări și la verificările CNAS"
            >
              Salvează
            </NMButton>
          </div>
        </form>
      </section>

      <AgentWorkstations />

      <section className="grid gap-4 border border-border-muted bg-card p-6">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Certificate înregistrate
          </h2>
          <p className="text-sm text-muted-foreground">
            NeuralMed nu păstrează niciodată cheia privată, PIN-ul sau parola certificatului — doar
            datele publice (titular, furnizor, valabilitate).
          </p>
        </div>
        {settings.credentials.length === 0 ? (
          <p className="text-sm text-muted-foreground">Niciun certificat conectat încă.</p>
        ) : (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {settings.credentials.map((c) => (
              <li key={c.id} className="grid gap-0.5 bg-card p-3">
                <span className="truncate text-sm">
                  {c.memberName ?? "Cabinet"} · {PROVIDER_LABELS[c.provider] ?? c.provider}
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {c.status}
                  {c.validTo ? ` · valabil până la ${new Date(c.validTo).toLocaleDateString("ro-RO")}` : ""}
                  {c.registeredProd ? " · înregistrat CNAS" : c.registeredTest ? " · înregistrat CNAS test" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ReadinessItem({ done, title, detail }: { done: boolean; title: string; detail: string }) {
  return (
    <li className="flex items-start gap-3 bg-card p-3">
      <span
        aria-hidden
        className={cn(
          "mt-0.5 font-mono text-xs",
          done ? "text-success" : "text-faint",
        )}
      >
        {done ? "✓" : "○"}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-sm">
          {title}
          <span className="sr-only">{done ? " — gata" : " — de făcut"}</span>
        </span>
        <span className="text-sm text-muted-foreground">{detail}</span>
      </span>
    </li>
  );
}
