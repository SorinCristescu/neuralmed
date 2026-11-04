"use client";

import * as React from "react";
import Link from "next/link";
import { Smartphone } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import {
  demoTeleconsultPhoneLink,
  prepareDemoTeleconsult,
  restartDemoTeleconsult,
  type DemoTeleconsult,
} from "@/features/demo/server/teleconsult-actions";
import { notify } from "@/lib/toast";

// Dr. Ana Pop and Vlad Munteanu side by side (#294, Q-F1): two frames of the
// same app. The cabinet frame is the doctor's Fișa with the call; the portal
// frame is Vlad's way in, camera check, waiting room and call. On the demo the
// portal is always Vlad's (src/lib/demo/patient.ts), so both run in one
// browser. «Deschide pe telefon» moves Vlad's side to the visitor's phone.

const FRAME_ALLOW = "camera; microphone; autoplay; fullscreen";

export function DemoTeleconsultSplit() {
  const [state, setState] = React.useState<DemoTeleconsult | null>(null);
  const [phone, setPhone] = React.useState<{ qr: string; url: string } | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    let live = true;
    void prepareDemoTeleconsult()
      .then((s) => live && setState(s))
      .catch(() => live && setState({ ok: false, error: "Nu am putut pregăti teleconsultația." }));
    return () => {
      live = false;
    };
  }, []);

  function restart(appointmentId: string) {
    startTransition(async () => {
      const s = await restartDemoTeleconsult(appointmentId);
      if (!s.ok) notify.error(s.error);
      setPhone(null);
      setState(s);
    });
  }

  function openOnPhone(appointmentId: string) {
    startTransition(async () => {
      const r = await demoTeleconsultPhoneLink(appointmentId);
      if (!r.ok) {
        notify.error(r.error);
        return;
      }
      setPhone({ qr: r.qr, url: r.url });
    });
  }

  if (state === null) return <p className="text-sm text-muted-foreground">Se pregătește teleconsultația…</p>;
  if (!state.ok) return <p className="text-sm text-danger-strong">{state.error}</p>;
  if (state.state !== "open") {
    return (
      <section className="grid max-w-2xl gap-3 border border-border-muted bg-card p-6" data-doc="teleconsultatie-demo-inchisa">
        <h1 className="font-heading text-xl font-semibold">Teleconsultația, din ambele părți</h1>
        {state.state === "closed" ? (
          <>
            <p className="text-sm text-muted-foreground">
              Teleconsultația de azi a lui Vlad Munteanu e închisă sau în afara programului video. Pregătiți una cu intrarea
              deschisă acum.
            </p>
            <NMButton type="button" className="w-fit" disabled={pending} onClick={() => restart(state.appointmentId)}>
              Pregătește o teleconsultație acum
            </NMButton>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Vlad Munteanu nu are azi o teleconsultație. Resetați cabinetul din Configurator demo ca să o primiți din nou.
          </p>
        )}
      </section>
    );
  }

  const { appointmentId, patientId } = state;
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-0.5">
          <h1 className="font-heading text-xl font-semibold">Teleconsultația, din ambele părți</h1>
          <p className="text-sm text-muted-foreground">
            În dreapta, Vlad intră în sala de așteptare. În stânga, Dr. Ana Pop apasă «Intră în apel», apoi «Primește». Apelul e
            simulat.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {phone ? (
            <NMButton type="button" variant="ghost" size="sm" onClick={() => setPhone(null)}>
              Pacientul înapoi pe ecran
            </NMButton>
          ) : (
            <NMButton type="button" variant="ghost" size="sm" disabled={pending} onClick={() => openOnPhone(appointmentId)} data-doc="deschide-pe-telefon">
              <Smartphone aria-hidden className="size-4" /> Deschide pe telefon
            </NMButton>
          )}
          <Link href="/demo-cabinet" className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground hover:text-foreground">
            Configurator demo
          </Link>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_400px]" data-doc="ecran-impartit">
        <section className="grid min-h-[480px] grid-rows-[auto_minmax(0,1fr)] border border-border" aria-label="Medicul">
          <p className="border-b border-border-muted px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            Ca medic · Dr. Ana Pop
          </p>
          <iframe
            title="Dr. Ana Pop: Fișa și apelul"
            src={`/patients/${patientId}?teleconsult=${appointmentId}`}
            allow={FRAME_ALLOW}
            className="size-full"
          />
        </section>
        <section className="grid min-h-[480px] grid-rows-[auto_minmax(0,1fr)] border border-border" aria-label="Pacientul" data-doc="partea-pacientului">
          <p className="border-b border-border-muted px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            Ca pacient · Vlad Munteanu
          </p>
          {phone ? (
            <div className="grid content-start justify-items-center gap-3 p-6 text-center" data-doc="qr-telefon" data-link={phone.url}>
              {/* eslint-disable-next-line @next/next/no-img-element -- data: URL QR code */}
              <img src={phone.qr} alt="Cod QR: partea lui Vlad pe telefon" className="size-56" />
              <p className="text-sm">Scanați codul cu telefonul: intrați ca Vlad, direct la verificarea camerei.</p>
              <p className="text-xs text-muted-foreground">Codul merge o singură dată, în 5 minute.</p>
            </div>
          ) : (
            <iframe
              title="Vlad Munteanu: portalul"
              src={`/portal/teleconsultatie/${appointmentId}`}
              allow={FRAME_ALLOW}
              className="size-full"
            />
          )}
        </section>
      </div>
    </>
  );
}
