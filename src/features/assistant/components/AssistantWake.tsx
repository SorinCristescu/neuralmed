"use client";

import * as React from "react";

import {
  computeWakeState,
  SCRIBE_RECORDING_EVENT,
  type ScribeRecordingDetail,
  type WakeState,
} from "@/features/assistant/wake/coordinator";
import { startWakeEngine, type WakeEngine } from "@/features/assistant/wake/porcupine";

// Continuous listening (TASK-106): arms the on-device wake engine per the
// coordinator's rules (desktop-only; auto-suspends while a Scribe capture is
// active) and shows the PERMANENT visible listening indicator whenever the
// engine is armed — trust + legal, not optional.

const DESKTOP_QUERY = "(pointer: fine) and (min-width: 1024px)";

function subscribeDesktop(cb: () => void): () => void {
  const m = window.matchMedia(DESKTOP_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

export function AssistantWake({
  assistantName,
  onWake,
}: {
  assistantName: string;
  onWake: () => void;
}) {
  const [scribeActive, setScribeActive] = React.useState(false);
  const [engineUp, setEngineUp] = React.useState(false);
  const engineRef = React.useRef<WakeEngine | null>(null);
  // Media-query as an external store — no synchronous setState in effects,
  // and resizes/pointer changes re-evaluate the desktop gate live.
  const desktop = React.useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false, // SSR: never armed
  );

  React.useEffect(() => {
    const onScribe = (e: Event) =>
      setScribeActive((e as CustomEvent<ScribeRecordingDetail>).detail.active);
    window.addEventListener(SCRIBE_RECORDING_EVENT, onScribe);
    return () => window.removeEventListener(SCRIBE_RECORDING_EVENT, onScribe);
  }, []);

  const state: WakeState = computeWakeState({
    enabled: true, // mounted only when activation_mode === 'continuous'
    desktop,
    scribeActive,
  });

  // Arm/disarm the engine on state transitions.
  React.useEffect(() => {
    let cancelled = false;
    if (state === "listening" && !engineRef.current) {
      void startWakeEngine({ assistantName, onWake }).then((engine) => {
        if (cancelled) {
          void engine?.stop();
          return;
        }
        engineRef.current = engine;
        setEngineUp(Boolean(engine));
      });
    }
    if (state !== "listening" && engineRef.current) {
      void engineRef.current.stop();
      engineRef.current = null;
      setEngineUp(false);
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, assistantName]);

  React.useEffect(
    () => () => {
      void engineRef.current?.stop();
      engineRef.current = null;
    },
    [],
  );

  // The indicator is PERMANENT while armed (and explains the suspension).
  if (state === "off" || (state === "listening" && !engineUp)) return null;
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 border border-border bg-background px-3 py-1.5 shadow-sm"
    >
      <span
        className={`h-2 w-2 rounded-full ${
          state === "listening" ? "animate-pulse bg-destructive" : "bg-faint"
        }`}
      />
      <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
        {state === "listening"
          ? `Ascultă: „${assistantName}"`
          : "Asistent suspendat — consultație în curs"}
      </span>
    </div>
  );
}
