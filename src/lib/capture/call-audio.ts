import * as React from "react";

// The sound of a Teleconsultație for the scribe (#255, plan T6). The call
// panel (DoctorCallPanel's Room) registers a mixer of its two audio streams,
// the doctor's microphone and the patient's voice; the capture screen on the
// Fișa (CaptureView) takes a mixed stream from it instead of opening the
// microphone. They live in different trees of the page, hence a tiny
// module-level registry. Mixing is WebAudio: each take is its own
// destination, fed by the current streams, rewired when a stream changes
// (a reconnection) and released when the recorder stops.

export type CallAudioTake = { stream: MediaStream; release: () => void };
export type CallMixer = {
  setStreams: (streams: (MediaStream | null)[]) => void;
  take: () => CallAudioTake;
  dispose: () => void;
};

let registered: CallMixer | null = null;
let inUse = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function registerCallAudio(mixer: CallMixer): () => void {
  registered = mixer;
  notify();
  return () => {
    if (registered === mixer) registered = null;
    notify();
  };
}

/** A mixed stream of the call, or null when no call is on this page. */
export function takeCallAudio(): CallAudioTake | null {
  return registered ? registered.take() : null;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** A call is on this page: the capture records it (doctor + patient). */
export function useCallAudioAvailable(): boolean {
  return React.useSyncExternalStore(subscribe, () => registered !== null, () => false);
}

/** The scribe is recording the call right now (the close screen warns). */
export function useCallAudioInUse(): boolean {
  return React.useSyncExternalStore(subscribe, () => inUse > 0, () => false);
}

type Take = { dest: MediaStreamAudioDestinationNode; sources: MediaStreamAudioSourceNode[] };

export function createCallMixer(): CallMixer {
  let ctx: AudioContext | null = null;
  let streams: MediaStream[] = [];
  const takes = new Set<Take>();

  const wire = (t: Take) => {
    t.sources.forEach((s) => s.disconnect());
    t.sources = streams
      .filter((s) => s.getAudioTracks().length > 0)
      .map((s) => {
        const src = ctx!.createMediaStreamSource(new MediaStream(s.getAudioTracks()));
        src.connect(t.dest);
        return src;
      });
  };

  return {
    setStreams(list) {
      streams = list.filter((s): s is MediaStream => s !== null);
      if (ctx) takes.forEach(wire);
    },
    take() {
      ctx ??= new AudioContext();
      void ctx.resume();
      const t: Take = { dest: ctx.createMediaStreamDestination(), sources: [] };
      takes.add(t);
      wire(t);
      inUse++;
      notify();
      let released = false;
      return {
        stream: t.dest.stream,
        release() {
          if (released) return;
          released = true;
          t.sources.forEach((s) => s.disconnect());
          takes.delete(t);
          inUse--;
          notify();
        },
      };
    },
    dispose() {
      takes.forEach((t) => t.sources.forEach((s) => s.disconnect()));
      inUse -= takes.size;
      takes.clear();
      void ctx?.close();
      ctx = null;
      notify();
    },
  };
}
