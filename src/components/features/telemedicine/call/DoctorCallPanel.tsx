"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import {
  admitPatient,
  closeCall,
  confirmIdentity,
  doctorIncident,
  getDoctorCall,
} from "@/features/telemedicine/server/call-actions";
import type { DoctorCallAccess } from "@/features/telemedicine/server/call";
import { notify } from "@/lib/toast";

import { useCall } from "./call-context";
import SimulatedCall from "./SimulatedCall";
import { CallControls, VideoTile } from "./ui";
import WherebyCall from "./WherebyCall";

// The doctor's side of a Teleconsultație (#253), beside the Fișa (layout A,
// Q-C1; HG 1133 art. 9(3) wants the record open during the call). The doctor
// enters, sees the waiting room, lets the patient in, confirms the identity
// (Q-C3: the patient shows the ID to the camera) and closes the call for
// everyone. Only the appointment's own doctor gets in (Q-C6).

const REFUSAL: Record<string, string> = {
  early: "Apelul se deschide cu 10 minute înainte de ora programării.",
  closed: "Fereastra apelului s-a închis.",
  ended: "Teleconsultația s-a încheiat.",
  cancelled: "Programarea a fost anulată.",
  not_your_patient: "Doar medicul programării intră în apel.",
  unavailable: "Teleconsultațiile nu sunt disponibile.",
};

export default function DoctorCallPanel({ appointmentId, patientName }: { appointmentId: string; patientName: string }) {
  const router = useRouter();
  const [access, setAccess] = React.useState<DoctorCallAccess | null>(null);
  const [entered, setEntered] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void getDoctorCall(appointmentId).then((a) => live && setAccess(a));
    return () => {
      live = false;
    };
  }, [appointmentId]);

  const close = () => router.replace(window.location.pathname + window.location.search.replace(/[?&]teleconsult=[^&]*/, "").replace(/^&/, "?"));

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
  if (!entered) {
    return (
      <div className="grid gap-3 p-4 text-white" data-doc="panou-teleconsultatie">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-[#9E9E9E]">Teleconsultație</p>
        <p className="text-sm">{patientName}</p>
        <NMButton type="button" onClick={() => setEntered(true)}>
          Intră în apel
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
    onIncident: (kind: "reconnecting" | "reconnected") => void doctorIncident(appointmentId, kind),
  };
  const room = <Room access={access} patientName={patientName} onDone={close} />;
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
  onDone,
}: {
  access: Extract<DoctorCallAccess, { ok: true }>;
  patientName: string;
  onDone: () => void;
}) {
  const call = useCall();
  const [identityAt, setIdentityAt] = React.useState(access.identityVerifiedAt);
  const [ending, setEnding] = React.useState(false);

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

  async function end() {
    setEnding(true);
    call.endForAll();
    const r = await closeCall(access.appointmentId);
    if (!r.ok) notify.error(r.message);
    else notify.success("Teleconsultația s-a încheiat.");
    onDone();
  }

  const inCall = Boolean(call.remote);
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2 text-white" data-doc="apel-medic">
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
      <div className="relative min-h-0 flex-1">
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
      <CallControls
        micOn={call.micOn}
        camOn={call.camOn}
        onMic={call.toggleMic}
        onCam={call.toggleCam}
        onLeave={() => !ending && void end()}
        leaveLabel="Închide teleconsultația pentru amândoi"
      />
    </div>
  );
}
