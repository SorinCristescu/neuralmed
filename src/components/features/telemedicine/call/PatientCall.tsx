"use client";

import * as React from "react";
import Link from "next/link";

import { NMButton } from "@/components/nm/button";
import { imHere, patientIncident } from "@/features/telemedicine/server/call-actions";
import type { CallProvider } from "@/features/telemedicine/server/call";

import { useCall, type CallIncident } from "./call-context";
import { TeleconsultChat } from "../chat/TeleconsultChat";
import SimulatedCall from "./SimulatedCall";
import { CallControls, VideoTile } from "./ui";
import WherebyCall from "./WherebyCall";

// The patient's Teleconsultație (#253), one page from start to end (on an
// iPhone the camera permission is asked again on every load, so nothing
// navigates during the call): the camera check (Q-B5), the waiting room
// (Q-B6: the state, the doctor's quick message), then the call. While it is
// open the page tells the server every 15 s that the patient is there («Vă
// așteaptă» in the doctor's Azi) and gets the doctor's message back.

export type PatientCallProps = {
  appointmentId: string;
  provider: CallProvider;
  roomUrl: string | null;
  physicianName: string;
  practiceName: string;
};

export default function PatientCall(props: PatientCallProps) {
  const [checked, setChecked] = React.useState(false);
  const { appointmentId } = props;
  const onIncident = React.useCallback((kind: CallIncident) => void patientIncident(appointmentId, kind), [appointmentId]);
  if (!checked) return <DeviceCheck onReady={() => setChecked(true)} />;
  const common = { host: false, displayName: "Pacient", remoteName: props.physicianName, onIncident };
  return props.provider === "whereby" && props.roomUrl ? (
    <WherebyCall {...common} roomUrl={props.roomUrl}>
      <InCall {...props} />
    </WherebyCall>
  ) : (
    <SimulatedCall {...common}>
      <InCall {...props} />
    </SimulatedCall>
  );
}

/** The camera, the microphone and the connection, before the waiting room (Q-B5). */
export function DeviceCheck({ onReady }: { onReady: () => void }) {
  const [stream, setStream] = React.useState<MediaStream | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [level, setLevel] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    let ctx: AudioContext | null = null;
    let raf = 0;
    let got: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ audio: true, video: true })
      .then((s) => {
        got = s;
        if (!live) return s.getTracks().forEach((t) => t.stop());
        setStream(s);
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(s).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          setLevel(Math.min(1, data.reduce((a, b) => a + b, 0) / data.length / 60));
          raf = requestAnimationFrame(tick);
        };
        tick();
      })
      .catch(() => setError("Nu avem acces la cameră sau la microfon."));
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      void ctx?.close();
      got?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="grid gap-4" data-doc="verificare-camera">
      <VideoTile stream={stream} muted mirrored label="Dumneavoastră" className="aspect-[4/5] w-full rounded-[var(--r-card)] sm:aspect-video" />
      {error ? (
        <div role="alert" className="grid gap-2 rounded-[var(--r-ctl)] border border-danger-strong p-3 text-sm">
          <p className="font-medium">{error}</p>
          <p className="text-muted-foreground">
            Pe iPhone: Setări › Safari › Cameră și Microfon › Permite. Pe Android: atingeți lacătul de lângă adresă ›
            Permisiuni. Apoi reîncărcați pagina.
          </p>
        </div>
      ) : (
        <ul className="grid gap-2 rounded-[var(--r-card)] bg-card p-3 text-sm">
          <li className="flex items-center justify-between">
            <span>Camera</span>
            <span className="font-mono text-xs">{stream ? "merge" : "se pornește…"}</span>
          </li>
          <li className="flex items-center justify-between">
            <span>Microfonul</span>
            <span className="flex h-3 w-24 items-center overflow-hidden rounded-full bg-surface-deep" aria-label="Nivelul microfonului">
              <span className="h-full bg-success transition-[width] duration-100" style={{ width: `${Math.round(level * 100)}%` }} />
            </span>
          </li>
        </ul>
      )}
      <NMButton type="button" onClick={onReady} disabled={!stream}>
        Intră în sala de așteptare
      </NMButton>
    </div>
  );
}

function InCall({ appointmentId, physicianName }: PatientCallProps) {
  const call = useCall();
  const { join, status } = call;
  const [doctorMessage, setDoctorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    join();
    // Join once, when the call mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // «I am here», every 15 s, while waiting or in the call; the answer
  // carries the doctor's quick message (Q-C5).
  React.useEffect(() => {
    if (!["knocking", "on_hold", "connected"].includes(status)) return;
    const beat = () => void imHere(appointmentId).then((r) => r && setDoctorMessage(r.message));
    beat();
    const t = window.setInterval(beat, 15_000);
    return () => window.clearInterval(t);
  }, [status, appointmentId]);

  if (status === "ended" || status === "left" || status === "rejected") {
    return (
      <div className="grid gap-3 rounded-[var(--r-card)] bg-card p-4" data-doc="apel-incheiat">
        <p className="text-base font-medium">
          {status === "ended" ? "Teleconsultația s-a încheiat." : status === "rejected" ? "Medicul nu vă poate primi acum." : "Ați ieșit din teleconsultație."}
        </p>
        <p className="text-sm text-muted-foreground">Documentele emise de medic ajung în fișa dumneavoastră din portal.</p>
        <Link href={`/portal/programari/${appointmentId}`} className="text-sm text-primary underline-offset-4 hover:underline">
          Înapoi la programare
        </Link>
      </div>
    );
  }

  if (status !== "connected") {
    return (
      <div className="grid gap-4" data-doc="sala-asteptare">
        <div className="grid gap-1 rounded-[var(--r-card)] bg-card p-4 text-center">
          <span className="mx-auto size-2.5 animate-pulse rounded-full bg-success" aria-hidden />
          <p className="mt-1 font-medium">{status === "connecting" ? "Se conectează…" : `${physicianName} a fost anunțat(ă).`}</p>
          <p className="text-sm text-muted-foreground">Vă primește în curând. Nu închideți pagina.</p>
        </div>
        {doctorMessage && (
          <div role="status" className="rounded-[var(--r-card)] bg-primary-soft p-3 text-sm" data-doc="mesaj-medic">
            <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{physicianName}</p>
            {doctorMessage}
          </div>
        )}
        <ChatCard appointmentId={appointmentId} physicianName={physicianName} />
        <VideoTile stream={call.local} muted mirrored label="Previzualizare" className="aspect-video w-full rounded-[var(--r-card)]" />
        <NMButton type="button" variant="ghost" onClick={call.leave}>
          Ies din sală
        </NMButton>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
    <div className="relative grid h-[min(78dvh,720px)] grid-rows-[minmax(0,1fr)_auto] gap-2 rounded-[var(--r-card)] bg-[#0E0F12] p-2" data-doc="apel-pacient">
      <div className="relative min-h-0">
        <VideoTile stream={call.remote} label={call.remoteName ?? physicianName} className="size-full rounded-[18px]" />
        <VideoTile stream={call.local} muted mirrored className="absolute right-2 top-2 aspect-[3/4] w-[30%] max-w-40 rounded-[10px] border border-white/25" />
        {call.reconnecting && (
          <p role="status" className="absolute inset-x-2 top-2 rounded-[8px] bg-warning-soft px-3 py-2 text-center text-sm">
            {call.lost
              ? "Legătura nu s-a refăcut. Verificați internetul sau reîncărcați pagina; medicul vă așteaptă."
              : "Legătura s-a întrerupt. Se reconectează…"}
          </p>
        )}
      </div>
      <CallControls rounded micOn={call.micOn} camOn={call.camOn} onMic={call.toggleMic} onCam={call.toggleCam} onLeave={call.leave} leaveLabel="Ies din apel" />
    </div>
    <ChatCard appointmentId={appointmentId} physicianName={physicianName} />
    </div>
  );
}

/** The chat with the doctor (Q-B6, Q-B11): photos or PDFs, in the waiting room and under the call. */
function ChatCard({ appointmentId, physicianName }: { appointmentId: string; physicianName: string }) {
  return (
    <div className="grid gap-2 rounded-[var(--r-card)] bg-card p-3">
      <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">Mesaje cu {physicianName}</p>
      <TeleconsultChat appointmentId={appointmentId} side="patient" otherName={physicianName} className="max-h-80" />
    </div>
  );
}
