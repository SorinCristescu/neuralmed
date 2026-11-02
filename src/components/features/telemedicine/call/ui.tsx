"use client";

import * as React from "react";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";

import { cn } from "@/lib/utils";

// The call's shared pieces (#253): a video tile for any MediaStream and the
// three controls (microphone, camera, leave). The patient's page rounds them
// (portal, phone); the doctor's panel keeps the cabinet's square corners.

export function VideoTile({
  stream,
  muted,
  mirrored,
  label,
  className,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  label?: string;
  className?: string;
}) {
  const ref = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div className={cn("relative overflow-hidden bg-[#1B1D22]", className)}>
      {stream ? (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted={muted}
          className={cn("size-full object-cover", mirrored && "-scale-x-100")}
        />
      ) : (
        <div className="grid size-full place-items-center font-mono text-xs text-[#9E9E9E]">Fără imagine</div>
      )}
      {label && (
        <span className="absolute bottom-2 left-2 rounded-[4px] bg-black/50 px-2 py-0.5 font-mono text-[11px] text-white">{label}</span>
      )}
    </div>
  );
}

export function CallControls({
  micOn,
  camOn,
  onMic,
  onCam,
  onLeave,
  leaveLabel,
  rounded,
}: {
  micOn: boolean;
  camOn: boolean;
  onMic: () => void;
  onCam: () => void;
  onLeave: () => void;
  leaveLabel: string;
  rounded?: boolean;
}) {
  const btn = cn(
    "grid size-11 place-items-center border text-white transition-colors duration-150",
    rounded ? "rounded-full border-transparent" : "border-white/20",
  );
  return (
    <div className="flex items-center justify-center gap-3" role="toolbar" aria-label="Controale apel">
      <button type="button" onClick={onMic} aria-pressed={!micOn} aria-label={micOn ? "Oprește microfonul" : "Pornește microfonul"} className={cn(btn, micOn ? "bg-[#2A2D35]" : "bg-[#DC2626]")}>
        {micOn ? <Mic className="size-5" /> : <MicOff className="size-5" />}
      </button>
      <button type="button" onClick={onCam} aria-pressed={!camOn} aria-label={camOn ? "Oprește camera" : "Pornește camera"} className={cn(btn, camOn ? "bg-[#2A2D35]" : "bg-[#DC2626]")}>
        {camOn ? <Video className="size-5" /> : <VideoOff className="size-5" />}
      </button>
      <button type="button" onClick={onLeave} aria-label={leaveLabel} className={cn(btn, "w-16 bg-[#DC2626]")}>
        <PhoneOff className="size-5" />
      </button>
    </div>
  );
}
