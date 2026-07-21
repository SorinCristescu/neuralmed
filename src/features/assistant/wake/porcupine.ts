"use client";

// Picovoice Porcupine wake-word engine wrapper (TASK-106, spec §3.4).
// ON-DEVICE WASM: nothing streams off the device before the wake word fires
// — Porcupine processes microphone frames locally; only AFTER a wake does
// the app start the normal (server-transcribed) voice query. Net-new vendor
// recorded in docs/compliance/dpa-register.md (no server-side data).
//
// Custom names need a keyword model (.ppn) trained in the Picovoice Console
// and served from /wake/<slug>.ppn; without the access key or the model the
// engine reports "unavailable" and continuous mode simply doesn't arm —
// never an error in the physician's face.

export type WakeEngine = {
  stop: () => Promise<void>;
};

export function keywordModelPath(assistantName: string): string {
  const slug = assistantName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics for the file name
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `/wake/${slug}.ppn`;
}

export async function startWakeEngine(input: {
  assistantName: string;
  onWake: () => void;
}): Promise<WakeEngine | null> {
  const accessKey = process.env.NEXT_PUBLIC_PICOVOICE_ACCESS_KEY;
  if (!accessKey || typeof window === "undefined") return null;

  const modelPath = keywordModelPath(input.assistantName);
  // The engine needs BOTH files served from /wake/: the trained keyword
  // (.ppn, per name) and Porcupine's base params (porcupine_params.pv).
  // A missing file means the founder hasn't provisioned this name yet —
  // stay silent rather than crash the console.
  const BASE_MODEL_PATH = "/wake/porcupine_params.pv";
  const probes = await Promise.all(
    [modelPath, BASE_MODEL_PATH].map((p) =>
      fetch(p, { method: "HEAD" }).catch(() => null),
    ),
  );
  if (probes.some((p) => !p?.ok)) return null;

  try {
    const [{ PorcupineWorker }, { WebVoiceProcessor }] = await Promise.all([
      import("@picovoice/porcupine-web"),
      import("@picovoice/web-voice-processor"),
    ]);
    const worker = await PorcupineWorker.create(
      accessKey,
      [{ label: input.assistantName, publicPath: modelPath }],
      () => input.onWake(),
      { publicPath: BASE_MODEL_PATH },
    );
    await WebVoiceProcessor.subscribe(worker);
    return {
      stop: async () => {
        await WebVoiceProcessor.unsubscribe(worker);
        worker.release();
      },
    };
  } catch (err) {
    console.error(
      "[assistant] wake engine failed to start:",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
