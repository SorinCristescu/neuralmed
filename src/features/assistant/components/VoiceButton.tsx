"use client";

import * as React from "react";

import { notify } from "@/lib/toast";

// Push-to-talk (TASK-104): hold the button, speak, release — the clip goes
// to /api/assistant/voice (Deepgram prerecorded, ro) and the transcript is
// handed to the chat. No always-on audio; capture exists only while held.

export function VoiceButton({
  onTranscript,
  disabled,
}: {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const [state, setState] = React.useState<"idle" | "recording" | "busy">("idle");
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
      const res = await fetch("/api/assistant/voice", { method: "POST", body: form });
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
    <button
      type="button"
      disabled={disabled || state === "busy"}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      aria-label="Țineți apăsat pentru a vorbi"
      title="Țineți apăsat pentru a vorbi"
      className={`flex h-10 w-10 shrink-0 items-center justify-center border text-sm ${
        state === "recording"
          ? "border-destructive bg-destructive text-white"
          : "border-border bg-background hover:bg-surface-deep"
      }`}
    >
      {state === "busy" ? "…" : "🎤"}
    </button>
  );
}
