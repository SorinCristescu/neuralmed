"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { TeleconsultInfo } from "@/components/features/portal/shell/NewAppointment";
import { acceptMyTeleconsult } from "@/features/portal/server/booking-actions";
import { TELECONSULT_INFO_VERSION } from "@/features/telemedicine/info-text";
import type { TeleconsultBlock } from "@/features/telemedicine/server/portal";
import { formatAppTime } from "@/lib/datetime";

// A Teleconsultație's block on its portal page (#252). Booked by the cabinet
// (Q-D1), the patient reads the HG 1133 information and accepts it here
// before the call; once accepted, the page says when, and the scribe choice.

export function TeleconsultAcceptance({ block }: { block: TeleconsultBlock }) {
  const router = useRouter();
  const [accepted, setAccepted] = React.useState(false);
  const [scribe, setScribe] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (block.acceptance) {
    return (
      <section className="grid gap-2 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:p-6" data-doc="acord-teleconsultatie">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Teleconsultația</h2>
        <p className="text-sm">
          Ați acceptat informațiile pe {formatAppTime(new Date(block.acceptance.acceptedAt), "d MMMM yyyy, 'ora' HH:mm")}.
          Asistentul AI al medicului {block.acceptance.scribeConsent ? "poate asculta apelul" : "nu ascultă apelul"}.
        </p>
        {block.open && (
          <Link
            href={`/portal/teleconsultatie/${block.appointmentId}`}
            className="justify-self-start rounded-[var(--r-ctl)] bg-primary px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-primary-foreground"
            data-doc="intra-teleconsultatie"
          >
            Intră în teleconsultație
          </Link>
        )}
        {block.open && (
          <p className="text-sm text-muted-foreground">
            Intrarea se deschide cu 10 minute înainte; primiți un memento atunci.
          </p>
        )}
      </section>
    );
  }
  if (!block.open) return null;

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const r = await acceptMyTeleconsult({
        appointmentId: block.appointmentId,
        patientId: block.patientId,
        infoVersion: TELECONSULT_INFO_VERSION,
        scribeConsent: scribe,
      });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      router.refresh();
    } catch {
      setError("Nu am putut salva. Încercați din nou.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-4 rounded-[var(--r-card)] border border-primary bg-card p-4 lg:p-6" data-doc="acord-teleconsultatie">
      <p className="text-sm">
        Cabinetul v-a programat la o teleconsultație. Înainte de apel, citiți informațiile și dați-vă acordul; fără acord,
        nu puteți intra în apel.
      </p>
      <TeleconsultInfo
        cabinetName={block.cabinetName}
        contact={block.contact}
        support={block.support}
        doctor={block.doctor}
        fee={block.fee}
        accepted={accepted}
        onAccepted={setAccepted}
        scribe={scribe}
        onScribe={setScribe}
      />
      {error && (
        <p role="alert" className="text-sm text-danger-strong">
          {error}
        </p>
      )}
      <div>
        <NMButton type="button" onClick={() => void accept()} disabled={!accepted || busy}>
          {busy ? "Se salvează…" : "Accept"}
        </NMButton>
      </div>
    </section>
  );
}
