"use client";

import * as React from "react";
import Link from "next/link";

import { NMButton } from "@/components/nm/button";
import { completeTestCall } from "@/features/telemedicine/server/live-actions";
import { notify } from "@/lib/toast";

import { useCall } from "./call-context";
import { DeviceCheck } from "./PatientCall";
import SimulatedCall from "./SimulatedCall";
import { CallControls, VideoTile } from "./ui";

// The test call (#253, Q-A7): once per doctor, before the portal offers
// them for Teleconsultații. The camera check, then the doctor's side of a
// call with a simulated patient: the waiting room, «Primește», the video.
// It passes when the doctor's own camera and microphone are live in the call.

const TEST_PATIENT = "Pacient de test";

export default function TestCall({ doctorName }: { doctorName: string }) {
  const [step, setStep] = React.useState<"check" | "call" | "done">("check");
  if (step === "done") {
    return (
      <div className="grid gap-3 border border-success bg-success-soft p-4" role="status" data-doc="apel-test-reusit">
        <p className="font-medium">Apelul de test a reușit.</p>
        <p className="text-sm text-muted-foreground">
          Camera și microfonul merg. Pacienții vă pot programa la teleconsultație, după ce adminul cabinetului termină pașii din
          Organizație › Telemedicină.
        </p>
        <Link href="/dashboard" className="text-sm text-primary underline-offset-4 hover:underline">
          Înapoi la Azi
        </Link>
      </div>
    );
  }
  if (step === "check") return <DeviceCheck onReady={() => setStep("call")} />;
  return (
    <div className="h-[min(70dvh,560px)] max-w-md border border-border bg-[#0E0F12]">
      <SimulatedCall host displayName={doctorName} remoteName={TEST_PATIENT}>
        <TestRoom onPassed={() => setStep("done")} />
      </SimulatedCall>
    </div>
  );
}

function TestRoom({ onPassed }: { onPassed: () => void }) {
  const call = useCall();
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    call.join();
    // Join once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const live = (kind: "audio" | "video") => call.local?.getTracks().some((t) => t.kind === kind && t.readyState === "live") ?? false;
  const mediaOk = live("audio") && live("video");

  async function pass() {
    setSaving(true);
    const r = await completeTestCall();
    setSaving(false);
    if (r.ok) onPassed();
    else notify.error(r.message);
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2 text-white" data-doc="apel-test">
      {call.waiting.map((w) => (
        <div key={w.id} className="flex items-center justify-between gap-2 border border-success/60 bg-[#0D2F2B] p-3 text-sm" role="status">
          <span>
            <span className="mr-2 inline-block size-2 rounded-full bg-success" aria-hidden />
            {w.name} vă așteaptă
          </span>
          <NMButton type="button" size="sm" onClick={() => call.admit(w.id)}>
            Primește
          </NMButton>
        </div>
      ))}
      <div className="relative min-h-0 flex-1">
        <VideoTile stream={call.remote} label={TEST_PATIENT} className="size-full" />
        {!call.remote && call.waiting.length === 0 && (
          <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center font-mono text-xs text-[#9E9E9E]">
            Pacientul de test intră în sala de așteptare…
          </p>
        )}
        <VideoTile stream={call.local} muted mirrored className="absolute bottom-2 right-2 aspect-[4/3] w-[38%] border border-white/25" />
      </div>
      {call.remote && (
        <div className="grid gap-2 border border-white/25 p-3 text-sm">
          {mediaOk ? (
            <p>Vă vedeți în colț, iar pacientul de test e în apel. Așa arată o teleconsultație.</p>
          ) : (
            <p role="alert">Camera sau microfonul nu merg în apel. Verificați permisiunile browserului și reîncercați.</p>
          )}
          <NMButton type="button" size="sm" disabled={!mediaOk || saving} onClick={() => void pass()}>
            Testul a reușit
          </NMButton>
        </div>
      )}
      <CallControls micOn={call.micOn} camOn={call.camOn} onMic={call.toggleMic} onCam={call.toggleCam} onLeave={call.leave} leaveLabel="Ieși din test" />
    </div>
  );
}
