"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import {
  getDemoPanel,
  resetDemoCabinet,
  switchDemoPersona,
  type DemoPanelData,
} from "@/features/demo/server/actions";
import { DEMO_PATIENT, DEMO_PERSONAS, type DemoPersonaKey } from "@/lib/demo/personas";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// The Demo page (docs/plans/cabinet-demo.md §Step 4, §Step 7).
// Who you are in the demo, the scribe recordings, and a clean reset.
// Fetched on mount; the (practice) column remounts per cabinet (AGENTS.md).

const LINK_BUTTON =
  "w-fit shrink-0 border border-border px-3 py-2 font-mono text-xs uppercase tracking-[0.04em] hover:bg-surface-card";

export function DemoPanel() {
  const router = useRouter();
  const [data, setData] = React.useState<DemoPanelData | null | undefined>(undefined);
  const [pending, startTransition] = React.useTransition();
  const [confirmReset, setConfirmReset] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void getDemoPanel()
      .then((d) => live && setData(d))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, []);

  function choose(key: DemoPersonaKey) {
    startTransition(async () => {
      const r = await switchDemoPersona(key);
      if (!r.ok) {
        notify.error(r.error);
        return;
      }
      setData((d) => (d ? { ...d, active: key } : d));
      // Every persona can see this page: stay here.
      router.refresh();
    });
  }

  function reset() {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    startTransition(async () => {
      const r = await resetDemoCabinet();
      if (!r.ok) {
        notify.error(r.error);
        return;
      }
      notify.success("Cabinetul demo se reconstruiește de la zero.");
      router.push("/dashboard");
      router.refresh();
    });
  }

  if (data === undefined) return <p className="text-sm text-muted-foreground">Se încarcă…</p>;
  if (data === null) return null;

  return (
    <div className="grid max-w-4xl gap-6">
      <section className="grid gap-4 border border-border-muted bg-card p-6">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Vedeți aplicația ca
          </h2>
          <p className="text-sm text-muted-foreground">
            Alegeți un membru al echipei demo: aplicația se schimbă exact cum o vede el, cu drepturile și
            pacienții lui.
          </p>
        </div>
        <ul className="grid gap-px border border-border-muted bg-border-muted sm:grid-cols-2 sm:[&>li:last-child:nth-child(odd)]:col-span-2">
          {DEMO_PERSONAS.map((p) => (
            <li key={p.key} className="flex flex-col gap-2 bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{p.displayName}</span>
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{p.label}</span>
              </div>
              <p className="flex-1 text-sm text-muted-foreground">{p.summary}</p>
              <NMButton
                size="sm"
                variant={p.key === data.active ? "primary" : "ghost"}
                disabled={pending || p.key === data.active}
                onClick={() => choose(p.key)}
                className="w-fit"
                hint="Aplicația se vede ca pentru acest rol; reveniți oricând de aici"
                disabledHint={p.key === data.active ? "Vedeți deja aplicația ca acest rol" : "Se schimbă…"}
              >
                {p.key === data.active ? "Activ acum" : "Vedeți ca acesta"}
              </NMButton>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2 border border-border-muted p-4 sm:flex-row sm:items-center sm:justify-between" data-doc="persoana-pacient">
          <div className="grid gap-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{DEMO_PATIENT.displayName}</span>
              <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{DEMO_PATIENT.label}</span>
            </div>
            <p className="text-sm text-muted-foreground">{DEMO_PATIENT.summary}</p>
          </div>
<Link href="/portal" className={LINK_BUTTON} data-doc="deschide-portalul">
            Deschide portalul
          </Link>
        </div>
      </section>

      <section className="flex flex-col gap-3 border border-border-muted bg-card p-6 sm:flex-row sm:items-center sm:justify-between" data-doc="teleconsultatie-ambele-parti">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Teleconsultația, din ambele părți
          </h2>
          <p className="text-sm text-muted-foreground">
            Dr. Ana Pop și Vlad Munteanu pe același ecran: Vlad intră în sala de așteptare, medicul îl primește, apelul
            pornește. Partea lui Vlad se poate deschide și pe telefon, cu un cod QR. Apelul e simulat.
          </p>
        </div>
        <Link href="/demo-cabinet/teleconsultatie" className={LINK_BUTTON}>
          Deschide
        </Link>
      </section>

      <section className="flex flex-col gap-3 border border-border-muted bg-card p-6 sm:flex-row sm:items-center sm:justify-between" data-doc="emailuri-pacienti">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Emailuri către pacienți
          </h2>
          <p className="text-sm text-muted-foreground">
            Ce primesc pacienții de la cabinetul demo: confirmări, mutări, mementouri, formulare. Adresele din datele demo sunt
            fictive, așa că emailurile lor apar doar aici.
          </p>
        </div>
        <Link href="/demo-cabinet/emailuri" className={LINK_BUTTON}>
          Deschide căsuța
        </Link>
      </section>

      {/* The scribe is a doctor's tool: a physician persona gets the recordings of its own scribe patients. */}
      {data.recordings.length > 0 && (
      <section className="grid gap-4 border border-border-muted bg-card p-6">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Înregistrări pentru scrib
          </h2>
          <p className="text-sm text-muted-foreground">
            Consultații fictive. Deschideți fișa pacientului, apăsați „Începe consultația”, porniți
            înregistrarea pe telefon lângă microfonul calculatorului, apoi „Încheie”. Scribul AI scrie nota
            ca într-o consultație reală.
          </p>
        </div>
        <ul className="grid gap-px border border-border-muted bg-border-muted md:grid-cols-2">
          {data.recordings.map((r) => (
            <li key={r.slug} className="flex gap-4 bg-card p-4">
              {r.qr ? (
                // eslint-disable-next-line @next/next/no-img-element -- data: URL QR code
                <img src={r.qr} alt={`Cod QR pentru înregistrarea ${r.slug}`} className="size-28 shrink-0" />
              ) : null}
              <div className="grid min-w-0 content-start gap-1">
                <span className="text-sm font-medium">
                  {r.slug}. {r.title}
                </span>
                <span className="text-xs text-muted-foreground">
                  {r.patient ? `Pacient: ${r.patient} · ` : ""}
                  {r.doctor}
                </span>
                {r.url ? (
                  <>
                    <audio controls preload="none" src={r.url} className="mt-1 w-full max-w-xs" />
                    <a
                      href={r.url}
                      download
                      className="font-mono text-xs uppercase tracking-[0.04em] underline underline-offset-4"
                    >
                      Descarcă
                    </a>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">Înregistrarea nu este încă disponibilă.</span>
                )}
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Scanați codul QR cu telefonul pentru a deschide înregistrarea direct pe el. Linkurile expiră după o
          oră.
        </p>
      </section>
      )}

      <section className="grid gap-3 border border-border-muted bg-card p-6">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Resetare
        </h2>
        <p className="text-sm text-muted-foreground">
          Cabinetul demo revine automat la starea inițială în fiecare noapte. Înainte de o prezentare îl
          puteți reseta acum: tot ce s-a modificat se pierde.
        </p>
        <NMButton
          size="sm"
          variant={confirmReset ? "danger" : "ghost"}
          disabled={pending}
          onClick={reset}
          onBlur={() => setConfirmReset(false)}
          className={cn("w-fit")}
          hint={
            confirmReset
              ? "Apăsați din nou: tot ce s-a modificat în demo se pierde"
              : "Cabinetul demo revine la starea inițială; vi se cere confirmarea"
          }
        >
          {confirmReset ? "Confirmați resetarea" : "Resetează acum"}
        </NMButton>
      </section>
    </div>
  );
}
