// Chunked visit recording engine (TASK-034, FR-006). Framework-free so the
// rotation/persistence logic is unit-testable; CaptureView owns uploads and
// all rendering.
//
// Pattern proven by the TASK-030 harness (src/app/dev/capture-test): the
// recorder is RESTARTED per segment instead of using timeslice, so every
// chunk is an independently playable file (incl. audio/mp4 on iOS Safari).
// Pause also flushes the current segment — resuming starts a fresh one, so
// paused stretches never sit inside a chunk.
//
// Interruption recovery (FR-006): the next chunk index and the elapsed clock
// are persisted per visit in localStorage. After a tab kill the physician
// resumes the SAME recording — new chunks continue the index sequence
// (signed uploads reject overwrites, so reusing an index would fail), and at
// most the in-flight segment (≤60 s) is lost.

export const VISIT_RECORDINGS_BUCKET = "visit-recordings";
export const CHUNK_SECONDS = 60;

export type ChunkMime = "audio/webm" | "audio/mp4" | "audio/ogg";

// audio/mp4 first: the only broadly reliable MediaRecorder output on iOS
// Safari (TASK-030 / docs/decisions/ios-capture.md).
const MIME_CANDIDATES = [
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
];

export function pickSupportedMime(
  isTypeSupported: (mime: string) => boolean,
): string | null {
  return MIME_CANDIDATES.find((m) => isTypeSupported(m)) ?? null;
}

export function baseMime(mime: string): ChunkMime {
  return mime.split(";")[0] as ChunkMime;
}

// ---------------------------------------------------------------------------
// per-visit capture state — survives tab death
// ---------------------------------------------------------------------------

const indexKey = (visitId: string) => `nm-visit-chunk-index:${visitId}`;
const elapsedKey = (visitId: string) => `nm-visit-elapsed:${visitId}`;

// Tiny external store over the localStorage entries so React reads them via
// useSyncExternalStore (SSR renders the 0-snapshot; no setState-in-effect).
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribeCaptureState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Chunks handed to upload so far — >0 on a fresh mount means the previous
 *  session was interrupted and this is a resume (FR-006 banner). */
export function storedChunkCount(visitId: string): number {
  return Number(localStorage.getItem(indexKey(visitId)) ?? "0");
}

/** Claim the next chunk index. Persisted BEFORE the upload starts so a crash
 *  mid-upload can never hand the same path out twice. */
export function takeChunkIndex(visitId: string): number {
  const next = storedChunkCount(visitId);
  localStorage.setItem(indexKey(visitId), String(next + 1));
  emit();
  return next;
}

/** Fast-forward the local index to the server's next free slot. Resuming on
 *  a DIFFERENT device starts from empty localStorage — without this, indices
 *  restart at 0, collide with uploaded paths, and audio would be dropped. */
export function seedChunkIndex(visitId: string, nextIndex: number): void {
  if (nextIndex > storedChunkCount(visitId)) {
    localStorage.setItem(indexKey(visitId), String(nextIndex));
    emit();
  }
}

export function storedElapsedSeconds(visitId: string): number {
  return Number(localStorage.getItem(elapsedKey(visitId)) ?? "0");
}

export function storeElapsedSeconds(visitId: string, seconds: number): void {
  localStorage.setItem(elapsedKey(visitId), String(seconds));
  emit();
}

/** Called once the visit ends — the resume banner must not reappear. */
export function clearCaptureState(visitId: string): void {
  localStorage.removeItem(indexKey(visitId));
  localStorage.removeItem(elapsedKey(visitId));
  emit();
}

// ---------------------------------------------------------------------------
// ChunkedRecorder
// ---------------------------------------------------------------------------

export type RecorderState = "idle" | "recording" | "paused" | "stopped";

type RecorderOptions = {
  visitId: string;
  chunkSeconds?: number;
  /** Called once per completed segment; the index is already claimed. */
  onChunk: (blob: Blob, index: number, mime: ChunkMime) => void;
  onError: (message: string) => void;
  /** OS took the microphone away (screen lock, incoming call). */
  onInterrupted?: (reason: string) => void;
};

export class ChunkedRecorder {
  #opts: RecorderOptions;
  #stream: MediaStream | null = null;
  #recorder: MediaRecorder | null = null;
  #rotateTimer: ReturnType<typeof setInterval> | null = null;
  #state: RecorderState = "idle";
  #mime: string | null = null;
  // Resolves when the CURRENT segment's stop event has delivered its data.
  // MediaRecorder.stop() flips state to "inactive" synchronously but emits
  // dataavailable/stop asynchronously — polling state would let stop() race
  // a rotation boundary and drop the final chunk.
  #segmentDone: Promise<void> = Promise.resolve();
  // A stream handed in by the caller (a Teleconsultație's mixed sound, #255):
  // given back through this instead of the microphone being opened.
  #release: (() => void) | null = null;

  constructor(opts: RecorderOptions) {
    this.#opts = opts;
  }

  get state(): RecorderState {
    return this.#state;
  }

  /**
   * Must be called from a user gesture (iOS Safari mic permission). With
   * `stream`, records that instead of the microphone (the call's mix, #255);
   * `release` gives it back when the recorder is done with it.
   */
  async start(opts?: { stream?: MediaStream; release?: () => void }): Promise<void> {
    if (this.#state !== "idle") return;
    this.#release = opts?.stream ? (opts.release ?? null) : null;
    const stream = opts?.stream ?? (await navigator.mediaDevices.getUserMedia({ audio: true }));
    // stop() may have been called while the permission prompt was open
    // (unmount, navigation) — recording anyway would leak a live mic.
    if (this.#state !== "idle") {
      stream.getTracks().forEach((t) => t.stop());
      this.#giveBack();
      return;
    }
    const mime = pickSupportedMime((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) {
      stream.getTracks().forEach((t) => t.stop());
      this.#giveBack();
      throw new Error("Niciun format audio suportat de acest browser.");
    }
    this.#stream = stream;
    this.#mime = mime;

    const track = stream.getAudioTracks()[0];
    track.onmute = () => this.#opts.onInterrupted?.("microfon suspendat de sistem");
    track.onended = () => this.#opts.onInterrupted?.("microfon oprit de sistem");

    this.#state = "recording";
    this.#startSegment();
    this.#startRotation();
  }

  /** Flushes the current segment, keeps the mic stream alive. */
  pause(): void {
    if (this.#state !== "recording") return;
    this.#state = "paused";
    this.#stopRotation();
    this.#stopSegment();
  }

  resume(): void {
    if (this.#state !== "paused" || !this.#stream?.active) return;
    this.#state = "recording";
    this.#startSegment();
    this.#startRotation();
  }

  /** Resolves after the final segment has been handed to onChunk. */
  stop(): Promise<void> {
    if (this.#state === "idle" || this.#state === "stopped") {
      // A start() awaiting getUserMedia sees "stopped" and releases the mic.
      this.#state = "stopped";
      return Promise.resolve();
    }
    this.#state = "stopped";
    this.#stopRotation();
    this.#stopSegment();
    // #segmentDone covers the rotation race: if the timer just stopped the
    // recorder, its data hasn't been delivered yet even though the recorder
    // already reads "inactive" — wait for the segment, not the state.
    return this.#segmentDone.finally(() => {
      this.#stream?.getTracks().forEach((t) => t.stop());
      this.#stream = null;
      this.#recorder = null;
      this.#giveBack();
    });
  }

  #giveBack(): void {
    this.#release?.();
    this.#release = null;
  }

  #startSegment(): void {
    if (!this.#stream || !this.#mime) return;
    const mime = this.#mime;
    const recorder = new MediaRecorder(this.#stream, { mimeType: mime });
    const index = takeChunkIndex(this.#opts.visitId);
    let segmentDone!: () => void;
    this.#segmentDone = new Promise<void>((resolve) => {
      segmentDone = resolve;
    });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.#opts.onChunk(e.data, index, baseMime(mime));
    };
    recorder.onerror = (e) => this.#opts.onError(String(e));
    recorder.onstop = () => {
      segmentDone();
      // Rotation: only an active recording rolls into the next segment.
      if (this.#state === "recording" && this.#stream?.active) {
        this.#startSegment();
      }
    };
    recorder.start();
    this.#recorder = recorder;
  }

  #stopSegment(): void {
    if (this.#recorder?.state === "recording") this.#recorder.stop();
  }

  #startRotation(): void {
    const seconds = this.#opts.chunkSeconds ?? CHUNK_SECONDS;
    this.#rotateTimer = setInterval(() => {
      // stop() flushes the segment; onstop starts the next one.
      this.#stopSegment();
    }, seconds * 1000);
  }

  #stopRotation(): void {
    if (this.#rotateTimer) {
      clearInterval(this.#rotateTimer);
      this.#rotateTimer = null;
    }
  }
}
