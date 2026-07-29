// Notification chime — two short sine tones, synthesized in the browser.
//
// Synthesized rather than shipped as an .mp3 on purpose: a couple of
// oscillator nodes cost nothing to download, add no binary asset to the repo,
// and need no network request at the moment they play (a reminder that only
// works online would be the wrong kind of reminder). It is also trivially
// tunable — the notes below are the whole sound.
//
// Everything here fails silently. The bell's badge is the primary signal; the
// chime is a nudge on top, and a browser that blocks audio must degrade to a
// silent badge rather than to an error.

// G5 → C6 → E6: an ascending major triad, arpeggiated fast enough that the
// tails overlap into a chord. Ascending and major is what makes it read as
// "here is something" rather than as an alarm; a falling or minor interval
// conventionally means "something failed".
const NOTES = [783.99, 1046.5, 1318.51];
// Gap between note onsets. Long enough to hear the arpeggio, short enough
// that the three still land as one sound.
const NOTE_SPACING_SECONDS = 0.085;

// What separates a bell from a test tone: real struck metal rings at
// INHARMONIC ratios, and its upper partials die away much faster than the
// fundamental. The 2.76 is the classic bell partial — a clean 3× would sound
// like an organ instead.
const PARTIALS: { ratio: number; gain: number; decaySeconds: number }[] = [
  { ratio: 1, gain: 1, decaySeconds: 1.2 },
  { ratio: 2, gain: 0.18, decaySeconds: 0.6 },
  { ratio: 2.76, gain: 0.035, decaySeconds: 0.3 },
];

// Deliberately quiet: this can fire in a room with a patient in it, and it
// repeats on a timer — a level that is pleasant once is grating on the tenth
// repeat. Tuned to sit under a conversation rather than interrupt one.
const MASTER_GAIN = 0.055;
// Rolls the top off so the chime is soft and distant rather than glassy.
// Lower than you would use for a one-shot alert, precisely because this recurs.
const LOWPASS_HZ = 3400;
// A gentle attack rather than an instant one: a hard start on a sine is an
// audible click, and a slower swell reads as softer even at the same level.
const ATTACK_SECONDS = 0.014;
// exponentialRampToValueAtTime cannot reach 0, so ramps start and end here.
const SILENT = 0.0001;

let sharedContext: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  // One context for the tab's lifetime — browsers cap how many you may create,
  // and a per-chime context would leak them.
  sharedContext ??= new Ctor();
  return sharedContext;
}

export async function playChime(): Promise<void> {
  const ctx = audioContext();
  if (!ctx) return;

  try {
    // Autoplay policy: the context starts suspended until the page has seen a
    // user gesture. resume() is a no-op once unlocked. If it is still not
    // running afterwards, the browser is refusing — stay silent.
    if (ctx.state === "suspended") await ctx.resume();
    if (ctx.state !== "running") return;

    // One shared output chain for the whole chime, so the notes are filtered
    // and levelled together rather than each fighting for the same headroom.
    const master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = LOWPASS_HZ;
    lowpass.Q.value = 0.7;
    master.connect(lowpass);
    lowpass.connect(ctx.destination);

    const now = ctx.currentTime;
    NOTES.forEach((frequency, index) => {
      const startsAt = now + index * NOTE_SPACING_SECONDS;

      for (const partial of PARTIALS) {
        const oscillator = ctx.createOscillator();
        const envelope = ctx.createGain();

        oscillator.type = "sine";
        oscillator.frequency.value = frequency * partial.ratio;

        // Fast attack, long exponential decay — the shape of something struck
        // and left to ring, which is what the ear reads as a bell.
        envelope.gain.setValueAtTime(SILENT, startsAt);
        envelope.gain.exponentialRampToValueAtTime(
          partial.gain,
          startsAt + ATTACK_SECONDS,
        );
        envelope.gain.exponentialRampToValueAtTime(
          SILENT,
          startsAt + partial.decaySeconds,
        );

        oscillator.connect(envelope);
        envelope.connect(master);
        oscillator.start(startsAt);
        // Nodes are one-shot: stopping schedules their own teardown.
        oscillator.stop(startsAt + partial.decaySeconds + 0.05);
      }
    });
  } catch {
    // Audio unavailable or blocked — the badge already carries the message.
  }
}
