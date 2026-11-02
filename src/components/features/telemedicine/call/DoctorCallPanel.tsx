"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import {
  admitPatient,
  confirmIdentity,
  doctorIncident,
  getDoctorCall,
  quickMessage,
  startCallScribe,
} from "@/features/telemedicine/server/call-actions";
import { QUICK_MESSAGES, type QuickMessage } from "@/features/telemedicine/live";
import type { DoctorCallAccess } from "@/features/telemedicine/server/call";
import { notify } from "@/lib/toast";

import { waitingToastId } from "../live/TeleconsultLive";

import { useCall, type CallIncident } from "./call-context";
import { afterClose, CloseSheet, type Closed } from "./CloseSheet";
import { createCallMixer, registerCallAudio, useCallAudioInUse } from "@/lib/capture/call-audio";
import { TeleconsultChat } from "../chat/TeleconsultChat";
import SimulatedCall from "./SimulatedCall";
import { CallControls, VideoTile } from "./ui";
import WherebyCall from "./WherebyCall";

// The doctor's side of a Teleconsultație (#253), beside the Fișa (layout A,
// Q-C1; HG 1133 art. 9(3) wants the record open during the call). The doctor
// enters, sees the waiting room, lets the patient in, confirms the identity
// (Q-C3: the patient shows the ID to the camera) and closes the call for
// everyone. Only the appointment's own doctor gets in (Q-C6). Until the
// patient is in, the doctor can send a quick message to the waiting room
// (Q-C5); a connection lost for 60 s asks what to do (Q-C7).

const REFUSAL: Record<string, string> = {
  early: "Apelul se deschide cu 10 minute înainte de ora programării.",
  closed: "Fereastra apelului s-a închis.",
  ended: "Teleconsultația s-a încheiat.",
  cancelled: "Programarea a fost anulată.",
  not_your_patient: "Doar medicul programării intră în apel.",
  unavailable: "Teleconsultațiile nu sunt disponibile.",
};

export default function DoctorCallPanel({ appointmentId }: { appointmentId: string }) {
  const router = useRouter();
  const [access, setAccess] = React.useState<DoctorCallAccess | null>(null);
  const [entered, setEntered] = React.useState(false);
  const [closing, setClosing] = React.useState(false);
  const onIncident = React.useCallback((kind: CallIncident) => void doctorIncident(appointmentId, kind), [appointmentId]);

  React.useEffect(() => {
    notify.dismiss(waitingToastId(appointmentId));
    let live = true;
    void getDoctorCall(appointmentId).then((a) => live && setAccess(a));
    return () => {
      live = false;
    };
  }, [appointmentId]);

  const close = () => router.replace(window.location.pathname + window.location.search.replace(/[?&]teleconsult=[^&]*/, "").replace(/^&/, "?"));
  const onClosed = (c: Closed) => {
    const next = afterClose(c);
    notify.success(next.message);
    if (next.href) router.push(next.href);
    else close();
  };

  if (!access) return <p className="p-4 font-mono text-xs text-[#9E9E9E]">Se pregătește apelul…</p>;
  if (!access.ok) {
    return (
      <div className="grid gap-3 p-4 text-sm text-white">
        <p>{REFUSAL[access.reason] ?? "Teleconsultația nu a fost găsită."}</p>
        <NMButton type="button" variant="ghost" size="sm" onClick={close}>
          Închide panoul
        </NMButton>
      </div>
    );
  }
  const patientName = access.patientName;
  if (!entered && closing) {
    return <CloseSheet appointmentId={appointmentId} onBack={() => setClosing(false)} beforeClose={() => undefined} onClosed={onClosed} />;
  }
  if (!entered) {
    return (
      <div className="grid gap-3 p-4 text-white" data-doc="panou-teleconsultatie">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-[#9E9E9E]">Teleconsultație</p>
        <p className="text-sm">{patientName}</p>
        <NMButton type="button" onClick={() => setEntered(true)}>
          Intră în apel
        </NMButton>
        <QuickMessages appointmentId={appointmentId} />
        <TeleconsultChat appointmentId={appointmentId} side="doctor" otherName={patientName} dark className="max-h-80 border-t border-white/15 pt-2" />
        <NMButton type="button" variant="ghost" size="sm" onClick={() => setClosing(true)}>
          Închide teleconsultația
        </NMButton>
        <NMButton type="button" variant="ghost" size="sm" onClick={close}>
          Închide panoul
        </NMButton>
      </div>
    );
  }
  const common = {
    host: true,
    displayName: access.physicianName,
    remoteName: patientName,
    onIncident,
  };
  const room = <Room access={access} patientName={patientName} onClosed={onClosed} />;
  return access.provider === "whereby" && access.hostRoomUrl ? (
    <WherebyCall {...common} roomUrl={access.hostRoomUrl}>
      {room}
    </WherebyCall>
  ) : (
    <SimulatedCall {...common}>{room}</SimulatedCall>
  );
}

function Room({
  access,
  patientName,
  onClosed,
}: {
  access: Extract<DoctorCallAccess, { ok: true }>;
  patientName: string;
  onClosed: (c: Closed) => void;
}) {
  const call = useCall();
  const [identityAt, setIdentityAt] = React.useState(access.identityVerifiedAt);
  const [closing, setClosing] = React.useState(false);
  const router = useRouter();

  // The call's sound for the scribe (#255): the doctor's microphone and the
  // patient's voice, offered to the capture screen on the Fișa.
  const [mixer] = React.useState(createCallMixer);
  React.useEffect(() => mixer.setStreams([call.local, call.remote]), [mixer, call.local, call.remote]);
  React.useEffect(() => {
    const off = registerCallAudio(mixer);
    return () => {
      off();
      mixer.dispose();
    };
  }, [mixer]);
  const scribeOn = useCallAudioInUse();
  const [startingScribe, setStartingScribe] = React.useState(false);
  async function startScribe() {
    setStartingScribe(true);
    const r = await startCallScribe(access.appointmentId);
    setStartingScribe(false);
    if (!r.ok) return notify.error(r.message);
    router.push(r.href);
  }

  React.useEffect(() => {
    call.join();
    // Join once, when the doctor enters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function admit(id: string) {
    call.admit(id);
    await admitPatient(access.appointmentId);
  }

  async function verify() {
    const r = await confirmIdentity(access.appointmentId);
    if (r.ok) setIdentityAt(new Date().toISOString());
    else notify.error(r.message);
  }


  const inCall = Boolean(call.remote);
  if (closing) {
    return <CloseSheet appointmentId={access.appointmentId} onBack={() => setClosing(false)} beforeClose={call.endForAll} onClosed={onClosed} />;
  }
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2 text-white" data-doc="apel-medic">
      {call.lost && (
        <div role="alert" className="grid gap-2 border border-warning bg-warning-soft p-3 text-sm text-foreground" data-doc="legatura-pierduta">
          <p>
            <b>Legătura nu s-a refăcut în 60 de secunde.</b> Incidentul e trecut în jurnal.
          </p>
          <div className="flex flex-wrap gap-2">
            <NMButton type="button" size="sm" variant="ghost" onClick={call.dismissLost}>
              Mai aștept
            </NMButton>
            <NMButton type="button" size="sm" onClick={() => setClosing(true)}>
              Închide teleconsultația
            </NMButton>
          </div>
        </div>
      )}
      {call.waiting.length > 0 && (
        <div className="grid gap-2 border border-success/60 bg-[#0D2F2B] p-3" role="status" data-doc="sala-asteptare-medic">
          {call.waiting.map((w) => (
            <div key={w.id} className="flex items-center justify-between gap-2">
              <span className="text-sm">
                <span className="mr-2 inline-block size-2 rounded-full bg-success" aria-hidden />
                {w.name === "Pacient" ? patientName : w.name} vă așteaptă
              </span>
              <NMButton type="button" size="sm" onClick={() => void admit(w.id)}>
                Primește
              </NMButton>
            </div>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-[3]">
        <VideoTile stream={call.remote} label={patientName} className="size-full" />
        {!inCall && call.waiting.length === 0 && (
          <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center font-mono text-xs text-[#9E9E9E]">
            {call.status === "connected" ? "Pacientul încă nu a intrat." : "Se conectează…"}
          </p>
        )}
        <VideoTile stream={call.local} muted mirrored className="absolute bottom-2 right-2 aspect-[4/3] w-[38%] border border-white/25" />
        {call.reconnecting && (
          <p role="status" className="absolute inset-x-2 top-2 bg-warning-soft px-3 py-2 text-center text-sm text-foreground">
            Legătura s-a întrerupt. Se reconectează…
          </p>
        )}
      </div>
      {(!inCall || call.reconnecting) && <QuickMessages appointmentId={access.appointmentId} />}
      {/* The chat under the video (layout A, Q-C1; Q-B11). */}
      <TeleconsultChat appointmentId={access.appointmentId} side="doctor" otherName={patientName} dark className="min-h-0 flex-[2] border-t border-white/15 pt-2" />
      {inCall && !identityAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-warning bg-warning-soft p-2 text-sm text-foreground" data-doc="confirmare-identitate">
          <span>
            <b>Confirmați identitatea.</b> Rugați pacientul să arate actul la cameră.
          </span>
          <NMButton type="button" size="sm" onClick={() => void verify()}>
            Am verificat actul
          </NMButton>
        </div>
      )}
      {identityAt && <p className="font-mono text-[11px] text-[#9E9E9E]">Identitate verificată.</p>}
      {inCall &&
        (scribeOn ? (
          <p role="status" className="font-mono text-[11px] text-[#9E9E9E]" data-doc="scribe-apel">
            <span className="mr-1.5 inline-block size-2 animate-pulse rounded-full bg-danger-strong" aria-hidden />
            Scribe-ul înregistrează apelul. Îl opriți din Fișă, cu «Încheie consultația».
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2" data-doc="scribe-apel">
            <NMButton type="button" size="sm" variant="ghost" disabled={startingScribe} onClick={() => void startScribe()}>
              Pornește scribe-ul
            </NMButton>
            <span className="text-[11px] text-[#9E9E9E]">
              {access.scribeConsent ? "Pacientul a permis asistentul AI." : "Pacientul nu a permis asistentul AI în portal."}
            </span>
          </div>
        ))}
      <CallControls
        micOn={call.micOn}
        camOn={call.camOn}
        onMic={call.toggleMic}
        onCam={call.toggleCam}
        onLeave={() => setClosing(true)}
        leaveLabel="Închide teleconsultația"
      />
    </div>
  );
}

/** The quick messages to the waiting room (Q-C5): the patient sees them within 15 s. */
function QuickMessages({ appointmentId }: { appointmentId: string }) {
  const [sent, setSent] = React.useState<QuickMessage | null>(null);
  async function send(key: QuickMessage) {
    const r = await quickMessage(appointmentId, key);
    if (r.ok) setSent(key);
    else notify.error(r.message);
  }
  return (
    <div className="grid gap-1.5" data-doc="mesaje-rapide">
      <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-[#9E9E9E]">Mesaj pentru pacient</p>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(QUICK_MESSAGES) as QuickMessage[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => void send(key)}
            aria-pressed={sent === key}
            className="border border-white/25 px-2 py-1 text-left text-xs text-white hover:bg-white/10 aria-pressed:border-success aria-pressed:bg-success/20"
          >
            {QUICK_MESSAGES[key]}
          </button>
        ))}
      </div>
      {sent && <p className="font-mono text-[11px] text-[#9E9E9E]" role="status">Trimis. Pacientul îl vede în sala de așteptare.</p>}
    </div>
  );
}
