"use client";

import * as React from "react";

import { CallContext, type CallApi, type CallProps, type CallStatus } from "./call-context";

// The call without Whereby (#253): the demo, and a machine without a Whereby
// key. The real camera and microphone show on the local side; the other side
// is a drawn picture with a name. The patient waits a moment in the waiting
// room, then is let in; the doctor sees a patient knock and lets them in.
// Nothing leaves the browser.

/** A moving picture of the other participant: a silhouette and a name, drawn on a canvas. */
function syntheticStream(name: string): { stream: MediaStream; stop: () => void } {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const g = canvas.getContext("2d")!;
  let raf = 0;
  const draw = (t: number) => {
    const breathe = Math.sin(t / 900) * 4;
    const grad = g.createLinearGradient(0, 0, 0, 480);
    grad.addColorStop(0, "#2A2D35");
    grad.addColorStop(1, "#1B1D22");
    g.fillStyle = grad;
    g.fillRect(0, 0, 640, 480);
    g.fillStyle = "#8a909c";
    g.beginPath();
    g.arc(320, 190 + breathe, 70, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(320, 420 + breathe, 150, 120, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = "rgba(0,0,0,.5)";
    g.fillRect(16, 432, Math.min(608, 24 + name.length * 11), 32);
    g.fillStyle = "#fff";
    g.font = "16px ui-monospace, monospace";
    g.fillText(name, 28, 454);
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  const stream = canvas.captureStream(15);
  return {
    stream,
    stop: () => {
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((tr) => tr.stop());
    },
  };
}

export default function SimulatedCall({ host, remoteName, children }: CallProps) {
  const [status, setStatus] = React.useState<CallStatus>("idle");
  const [local, setLocal] = React.useState<MediaStream | null>(null);
  const [remote, setRemote] = React.useState<MediaStream | null>(null);
  const [waiting, setWaiting] = React.useState<{ id: string; name: string }[]>([]);
  const [micOn, setMicOn] = React.useState(true);
  const [camOn, setCamOn] = React.useState(true);
  const synthetic = React.useRef<ReturnType<typeof syntheticStream> | null>(null);
  const timers = React.useRef<number[]>([]);

  const stopAll = React.useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    synthetic.current?.stop();
    synthetic.current = null;
    setLocal((s) => {
      s?.getTracks().forEach((tr) => tr.stop());
      return null;
    });
    setRemote(null);
  }, []);

  React.useEffect(() => stopAll, [stopAll]);

  const bringRemote = React.useCallback(() => {
    synthetic.current = syntheticStream(remoteName);
    setRemote(synthetic.current.stream);
  }, [remoteName]);

  const join = React.useCallback(async () => {
    setStatus("connecting");
    try {
      setLocal(await navigator.mediaDevices.getUserMedia({ audio: true, video: true }));
    } catch {
      setLocal(null);
      setCamOn(false);
      setMicOn(false);
    }
    if (host) {
      setStatus("connected");
      timers.current.push(window.setTimeout(() => setWaiting([{ id: "simulated-patient", name: remoteName }]), 2000));
    } else {
      setStatus("knocking");
      timers.current.push(
        window.setTimeout(() => {
          bringRemote();
          setStatus("connected");
        }, 4000),
      );
    }
  }, [host, remoteName, bringRemote]);

  const setTrack = (kind: "audio" | "video", on: boolean) =>
    local?.getTracks().filter((t) => t.kind === kind).forEach((t) => (t.enabled = on));

  const api: CallApi = {
    status,
    local,
    remote,
    remoteName,
    waiting,
    holdMessage: null,
    micOn,
    camOn,
    reconnecting: false,
    join: () => void join(),
    leave: () => {
      stopAll();
      setStatus("left");
    },
    toggleMic: () => {
      setTrack("audio", !micOn);
      setMicOn(!micOn);
    },
    toggleCam: () => {
      setTrack("video", !camOn);
      setCamOn(!camOn);
    },
    admit: () => {
      setWaiting([]);
      bringRemote();
    },
    hold: () => undefined,
    endForAll: () => {
      stopAll();
      setStatus("ended");
    },
  };
  return <CallContext.Provider value={api}>{children}</CallContext.Provider>;
}
