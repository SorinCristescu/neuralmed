import { clipUrl } from "./voice-lines";

// Ava's landing voice. A plain module (no React) that owns audio playback and
// drives the morphing logo's data-speaking for the REAL duration of each clip,
// so the wave bars animate exactly while she talks — instead of a fixed guess.
//
// It only ever plays once the visitor has enabled sound (the "Turn sound on"
// button click is the browser gesture that unlocks audio). Every failure mode —
// a missing mp3, a blocked play(), a dead /api/tts — degrades silently: the
// page keeps working, just without that clip. Muted behaviour is untouched;
// this is purely additive on top of the existing toggle.

type SetSpeaking = (on: boolean) => void;

export function createLandingAudio(setSpeaking: SetSpeaking) {
  let enabled = false;
  let current: HTMLAudioElement | null = null;
  // Reuse one <audio> per fixed clip so repeat plays don't refetch.
  const clips = new Map<string, HTMLAudioElement>();
  // name (lowercased) → object URL, so retyping the same name never re-hits the
  // TTS route.
  const nameUrls = new Map<string, string>();

  const stop = () => {
    if (current) {
      current.pause();
      current.currentTime = 0;
      current.onended = null;
      current.onerror = null;
      current = null;
    }
    setSpeaking(false);
  };

  const play = (el: HTMLAudioElement) => {
    stop();
    current = el;
    setSpeaking(true);
    const done = () => {
      if (current === el) {
        current = null;
        setSpeaking(false);
      }
    };
    el.onended = done;
    el.onerror = done;
    // play() may reject (autoplay policy, decode error) — degrade to silence.
    void el.play().catch(done);
  };

  const clipEl = (id: string) => {
    let el = clips.get(id);
    if (!el) {
      el = new Audio(clipUrl(id));
      el.preload = "auto";
      clips.set(id, el);
    }
    return el;
  };

  return {
    setEnabled(on: boolean) {
      enabled = on;
      if (!on) stop();
    },
    isEnabled: () => enabled,

    // Play a pre-generated fixed clip (greeting or a section id). No-op muted.
    playClip(id: string) {
      if (!enabled) return;
      play(clipEl(id));
    },

    // Play the closing typed-name line via the live TTS route. Async; safe to
    // fire-and-forget. Caller is expected to debounce.
    async playName(name: string) {
      if (!enabled) return;
      const key = name.toLowerCase();
      try {
        let url = nameUrls.get(key);
        if (!url) {
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ name }),
          });
          if (!res.ok) return; // 204/4xx/5xx → stay silent
          const blob = await res.blob();
          if (blob.size === 0) return;
          url = URL.createObjectURL(blob);
          nameUrls.set(key, url);
        }
        if (!enabled) return; // toggled off during the fetch
        play(new Audio(url));
      } catch {
        // network/parse error → silent
      }
    },

    stop,

    // Free object URLs on teardown.
    dispose() {
      stop();
      nameUrls.forEach((url) => URL.revokeObjectURL(url));
      nameUrls.clear();
      clips.clear();
    },
  };
}

export type LandingAudio = ReturnType<typeof createLandingAudio>;
