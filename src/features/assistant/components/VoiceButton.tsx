"use client";

import * as React from "react";

import { Hint } from "@/components/ui/hint";
import { notify } from "@/lib/toast";

// Push-to-talk (TASK-104): hold the button, speak, release — the clip goes
// to /api/assistant/voice (ElevenLabs Scribe, ro) and the transcript is
// handed to the chat. No always-on audio; capture exists only while held.

// Level-meter icon: five bars at rest, breathing while the mic is open. The
// staggered delays are what make it read as an audio stream instead of a
// loading spinner — and the mirrored pairs keep it visually centred.
//
// It is decorative: the button's own aria-label carries the meaning, and the
// live state is announced separately, so the SVG stays aria-hidden.
const BARS = [
  { height: 6, delay: "0ms" },
  { height: 11, delay: "140ms" },
  { height: 16, delay: "70ms" },
  { height: 11, delay: "210ms" },
  { height: 6, delay: "40ms" },
];

function LevelMeter({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className="h-5 w-5"
      fill="currentColor"
      aria-hidden
    >
      {BARS.map((bar, i) => (
        <rect
          key={i}
          x={2 + i * 4}
          y={(20 - bar.height) / 2}
          width={2}
          height={bar.height}
          rx={1}
          // fill-box + center origin so scaleY grows the bar about its own
          // middle; without it SVG scales about the viewBox origin.
          style={{
            transformBox: "fill-box",
            transformOrigin: "center",
            animationDelay: bar.delay,
          }}
          className={
            active
              ? "animate-[vu_900ms_ease-in-out_infinite] motion-reduce:animate-none"
              : undefined
          }
        />
      ))}
    </svg>
  );
}

export function VoiceButton({
  onTranscript,
  disabled,
}: {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const [state, setState] = React.useState<"idle" | "recording" | "busy">(
    "idle",
  );
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<BlobPart[]>([]);
  const supported =
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const start = async () => {
    if (!supported || disabled || state !== "idle") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        void submit(new Blob(chunksRef.current, { type: recorder.mimeType }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setState("recording");
    } catch {
      notify.error("Microfonul nu a putut fi pornit.");
    }
  };

  const stop = () => {
    if (state !== "recording") return;
    setState("busy");
    recorderRef.current?.stop();
  };

  const submit = async (blob: Blob) => {
    try {
      if (blob.size < 1000) return; // accidental tap — nothing worth sending
      const form = new FormData();
      form.append("audio", blob, "query.webm");
      const res = await fetch("/api/assistant/voice", {
        method: "POST",
        body: form,
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { transcript: string | null };
      if (data.transcript) onTranscript(data.transcript);
      else notify.error("Nu am înțeles — reîncercați.");
    } catch {
      notify.error("Transcrierea nu a reușit — reîncercați.");
    } finally {
      setState("idle");
    }
  };

  if (!supported) return null;

  return (
    // Top: the button sits in the panel's bottom bar.
    <Hint text="Țineți apăsat, vorbiți, apoi eliberați: întrebarea se trimite singură">
      <button
        type="button"
        disabled={disabled || state === "busy"}
        onPointerDown={start}
        onPointerUp={stop}
        onPointerLeave={stop}
        aria-label="Țineți apăsat pentru a vorbi"
        // Announced rather than shown: the icon change is visual only, so a
        // screen-reader user still learns the mic opened and closed.
        aria-pressed={state === "recording"}
        className={`flex h-12 w-12 shrink-0 items-center justify-center border transition-colors ${
          state === "recording"
            ? "border-primary bg-primary text-white"
            : "border-border bg-background text-foreground hover:bg-primary hover:text-white hover:border-primary"
        } ${state === "busy" ? "animate-pulse text-muted-foreground" : ""}`}
      >
        <LevelMeter active={state === "recording"} />
      </button>
    </Hint>
  );
}
