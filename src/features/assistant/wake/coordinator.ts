// Wake-word coordination logic (TASK-106) — PURE, so the suspend rules are
// unit-testable without WASM or a microphone. The engine listens iff:
//   enabled (continuous mode chosen) AND desktop AND NOT scribe-active.
// The Scribe auto-suspend is non-negotiable: the two must never contend for
// the microphone, and the assistant must never capture a consultation the
// Scribe owns.

export type WakeState = "listening" | "suspended_scribe" | "off";

export type WakeInputs = {
  enabled: boolean; // activation_mode === 'continuous'
  desktop: boolean; // continuous is desktop-gated (spec §3.4)
  scribeActive: boolean; // an AI Scribe capture owns the microphone
};

export function computeWakeState(inputs: WakeInputs): WakeState {
  if (!inputs.enabled || !inputs.desktop) return "off";
  if (inputs.scribeActive) return "suspended_scribe";
  return "listening";
}

// The window event CaptureView dispatches around the Scribe recording
// lifecycle; the wake engine subscribes to it.
export const SCRIBE_RECORDING_EVENT = "nm:scribe-recording";

export type ScribeRecordingDetail = { active: boolean };

export function dispatchScribeRecording(active: boolean): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ScribeRecordingDetail>(SCRIBE_RECORDING_EVENT, {
      detail: { active },
    }),
  );
}
