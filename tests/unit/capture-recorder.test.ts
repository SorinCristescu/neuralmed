import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  baseMime,
  ChunkedRecorder,
  clearCaptureState,
  pickSupportedMime,
  seedChunkIndex,
  storedChunkCount,
  storedElapsedSeconds,
  storeElapsedSeconds,
  takeChunkIndex,
} from "@/lib/capture/recorder";

// TASK-034: the recorder engine's rotation, pause/flush, and interruption
// persistence — the parts a killed tab depends on. Browser APIs are faked;
// the real-device behaviour is covered by the TASK-030 harness scenarios.

class FakeMediaRecorder {
  static created: FakeMediaRecorder[] = [];
  static supported = new Set(["audio/mp4"]);
  static isTypeSupported(mime: string) {
    return FakeMediaRecorder.supported.has(mime);
  }

  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;

  constructor(_stream: unknown, opts: { mimeType: string }) {
    this.mimeType = opts.mimeType;
    FakeMediaRecorder.created.push(this);
  }

  start() {
    this.state = "recording";
  }

  // Real MediaRecorder emits dataavailable, then stop.
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio"]) });
    this.onstop?.({});
  }
}

function makeStream() {
  const track = {
    stop: vi.fn(),
    onmute: null as null | (() => void),
    onunmute: null as null | (() => void),
    onended: null as null | (() => void),
  };
  const stream = {
    active: true,
    getAudioTracks: () => [track],
    getTracks: () => [track],
  };
  return { stream, track };
}

const VISIT = "visit-1";

describe("capture state persistence", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("claims sequential chunk indices that survive a new session", () => {
    expect(storedChunkCount(VISIT)).toBe(0);
    expect(takeChunkIndex(VISIT)).toBe(0);
    expect(takeChunkIndex(VISIT)).toBe(1);
    // "New tab" — a fresh reader sees the claimed count.
    expect(storedChunkCount(VISIT)).toBe(2);
    // Other visits are independent.
    expect(storedChunkCount("visit-2")).toBe(0);
  });

  it("seedChunkIndex only ever fast-forwards the counter", () => {
    // Cross-device resume: server ledger ahead of this browser.
    seedChunkIndex(VISIT, 5);
    expect(takeChunkIndex(VISIT)).toBe(5);
    // Stale/lower server value never rolls the counter back.
    seedChunkIndex(VISIT, 2);
    expect(takeChunkIndex(VISIT)).toBe(6);
  });

  it("persists and clears the elapsed clock with the indices", () => {
    storeElapsedSeconds(VISIT, 95);
    takeChunkIndex(VISIT);
    expect(storedElapsedSeconds(VISIT)).toBe(95);
    clearCaptureState(VISIT);
    expect(storedElapsedSeconds(VISIT)).toBe(0);
    expect(storedChunkCount(VISIT)).toBe(0);
  });
});

describe("pickSupportedMime", () => {
  it("prefers audio/mp4 (iOS Safari), falls back to webm/opus", () => {
    expect(pickSupportedMime((m) => m === "audio/mp4")).toBe("audio/mp4");
    expect(pickSupportedMime((m) => m.startsWith("audio/webm"))).toBe(
      "audio/webm;codecs=opus",
    );
    expect(pickSupportedMime(() => false)).toBeNull();
  });

  it("baseMime strips codec parameters", () => {
    expect(baseMime("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(baseMime("audio/mp4")).toBe("audio/mp4");
  });
});

describe("ChunkedRecorder", () => {
  let chunks: { index: number; mime: string }[];
  let stream: ReturnType<typeof makeStream>["stream"];
  let track: ReturnType<typeof makeStream>["track"];

  const newRecorder = (visitId = VISIT) =>
    new ChunkedRecorder({
      visitId,
      chunkSeconds: 60,
      onChunk: (_blob, index, mime) => chunks.push({ index, mime }),
      onError: () => {},
    });

  beforeEach(() => {
    vi.useFakeTimers();
    chunks = [];
    FakeMediaRecorder.created = [];
    ({ stream, track } = makeStream());
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("rotates into self-contained segments with sequential indices", async () => {
    const recorder = newRecorder();
    await recorder.start();
    expect(recorder.state).toBe("recording");
    expect(FakeMediaRecorder.created).toHaveLength(1);

    vi.advanceTimersByTime(60_000);
    expect(chunks).toEqual([{ index: 0, mime: "audio/mp4" }]);
    // Rotation started a fresh recorder for the next segment.
    expect(FakeMediaRecorder.created).toHaveLength(2);
    expect(FakeMediaRecorder.created[1].state).toBe("recording");

    vi.advanceTimersByTime(60_000);
    expect(chunks.map((c) => c.index)).toEqual([0, 1]);

    await recorder.stop();
    expect(chunks.map((c) => c.index)).toEqual([0, 1, 2]);
    expect(recorder.state).toBe("stopped");
    expect(track.stop).toHaveBeenCalled();
    // No zombie rotation after stop.
    vi.advanceTimersByTime(120_000);
    expect(chunks).toHaveLength(3);
  });

  it("pause flushes the open segment and halts rotation; resume continues", async () => {
    const recorder = newRecorder();
    await recorder.start();

    recorder.pause();
    expect(recorder.state).toBe("paused");
    expect(chunks.map((c) => c.index)).toEqual([0]);
    vi.advanceTimersByTime(180_000);
    expect(chunks).toHaveLength(1); // nothing recorded during the pause

    recorder.resume();
    expect(recorder.state).toBe("recording");
    vi.advanceTimersByTime(60_000);
    expect(chunks.map((c) => c.index)).toEqual([0, 1]);

    await recorder.stop();
    expect(chunks.map((c) => c.index)).toEqual([0, 1, 2]);
  });

  it("stop while paused emits no extra chunk (already flushed)", async () => {
    const recorder = newRecorder();
    await recorder.start();
    recorder.pause();
    expect(chunks).toHaveLength(1);
    await recorder.stop();
    expect(chunks).toHaveLength(1);
    expect(track.stop).toHaveBeenCalled();
  });

  it("a new session after a kill continues the persisted index sequence", async () => {
    const first = newRecorder();
    await first.start();
    vi.advanceTimersByTime(60_000);
    expect(chunks.map((c) => c.index)).toEqual([0]);
    // Tab killed: no stop(), no cleanup — only localStorage survives.

    const second = newRecorder();
    await second.start();
    await second.stop();
    // Segment 1 was claimed by the killed session's open recorder (lost,
    // ≤60 s by design); the resumed session records from index 2 on.
    expect(chunks.map((c) => c.index)).toEqual([0, 2]);
  });

  it("does not resume when the OS released the stream", async () => {
    const recorder = newRecorder();
    await recorder.start();
    recorder.pause();
    stream.active = false;
    recorder.resume();
    expect(recorder.state).toBe("paused");
  });

  it("stop() during getUserMedia releases the mic and never records", async () => {
    let grantMic!: (s: unknown) => void;
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: () => new Promise((r) => (grantMic = r)),
      },
    });
    const recorder = newRecorder();
    const started = recorder.start();
    // Unmount/navigation while the permission prompt is open.
    await recorder.stop();
    grantMic(stream);
    await started;
    expect(track.stop).toHaveBeenCalled();
    expect(FakeMediaRecorder.created).toHaveLength(0);
    expect(chunks).toHaveLength(0);
  });

  it("stop() at a rotation boundary still waits for the flushed segment", async () => {
    // Real MediaRecorder flips to "inactive" synchronously on stop() but
    // delivers dataavailable/stop asynchronously — model that.
    class DeferredFakeMediaRecorder extends FakeMediaRecorder {
      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          this.ondataavailable?.({ data: new Blob(["audio"]) });
          this.onstop?.({});
        });
      }
    }
    DeferredFakeMediaRecorder.created = [];
    vi.stubGlobal("MediaRecorder", DeferredFakeMediaRecorder);

    const recorder = newRecorder();
    await recorder.start();
    // The rotation timer fires: segment 0 is stopped, but its data is still
    // in flight when the user ends the visit.
    vi.advanceTimersByTime(60_000);
    expect(chunks).toHaveLength(0);
    await recorder.stop();
    // The final segment was delivered before stop() resolved.
    expect(chunks.map((c) => c.index)).toEqual([0]);
    expect(track.stop).toHaveBeenCalled();
  });
});
