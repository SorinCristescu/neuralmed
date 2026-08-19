import { afterEach, describe, expect, it, vi } from "vitest";

import { parseSttMessage, scribeRealtimeUrl } from "@/lib/stt/scribe-realtime";
import { frameUlaw, synthesizeMp3, synthesizeUlawStream } from "@/lib/messaging/tts";

// TASK-073: the STT message parser (ElevenLabs Scribe shapes), the μ-law
// wire framing, and the streaming TTS path against a fake fetch.

afterEach(() => vi.unstubAllEnvs());

describe("parseSttMessage", () => {
  it("committed transcript → turn; partial → partial", () => {
    expect(
      parseSttMessage(
        JSON.stringify({ message_type: "committed_transcript", text: "bună ziua" }),
      ),
    ).toEqual({ kind: "turn", transcript: "bună ziua" });
    expect(
      parseSttMessage(
        JSON.stringify({ message_type: "partial_transcript", text: "bună" }),
      ),
    ).toEqual({ kind: "partial", transcript: "bună" });
  });

  it("final transcript also closes a turn", () => {
    expect(
      parseSttMessage(
        JSON.stringify({ message_type: "final_transcript", text: "vreau o programare" }),
      ),
    ).toEqual({ kind: "turn", transcript: "vreau o programare" });
  });

  it("tolerates PascalCase message names and the WithTimestamps variants", () => {
    expect(
      parseSttMessage(JSON.stringify({ type: "CommittedTranscript", text: "da" })),
    ).toEqual({ kind: "turn", transcript: "da" });
    expect(
      parseSttMessage(
        JSON.stringify({
          message_type: "committed_transcript_with_timestamps",
          text: "da",
          words: [],
        }),
      ),
    ).toEqual({ kind: "turn", transcript: "da" });
  });

  it("empty transcripts, unknown types, and garbage are ignored", () => {
    expect(
      parseSttMessage(
        JSON.stringify({ message_type: "committed_transcript", text: "  " }),
      ),
    ).toEqual({ kind: "ignore" });
    expect(
      parseSttMessage(JSON.stringify({ message_type: "session_started" })),
    ).toEqual({ kind: "ignore" });
    expect(parseSttMessage("not json")).toEqual({ kind: "ignore" });
  });

  it("scribeRealtimeUrl carries ulaw 8k, VAD commits + configurable language", () => {
    vi.stubEnv("ELEVENLABS_STT_LANGUAGE", "ro");
    const url = new URL(scribeRealtimeUrl());
    expect(url.searchParams.get("audio_format")).toBe("ulaw_8000");
    expect(url.searchParams.get("commit_strategy")).toBe("vad");
    expect(url.searchParams.get("language_code")).toBe("ro");
  });
});

describe("frameUlaw", () => {
  it("splits into 160-byte frames, flushing the partial tail", () => {
    const frames = frameUlaw(Buffer.alloc(400));
    expect(frames.map((f) => f.length)).toEqual([160, 160, 80]);
    expect(frameUlaw(Buffer.alloc(0))).toEqual([]);
  });
});

describe("synthesizeUlawStream", () => {
  it("streams response chunks to onChunk in order", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi_test");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voice_test");
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3]));
        controller.close();
      },
    });
    const fetchFn = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toContain("/text-to-speech/voice_test/stream");
      expect(String(url)).toContain("output_format=ulaw_8000");
      expect((init?.headers as Record<string, string>)["xi-api-key"]).toBe("xi_test");
      return new Response(body, { status: 200 });
    });

    const chunks: number[][] = [];
    await synthesizeUlawStream("Salut", (c) => void chunks.push([...c]), fetchFn);
    expect(chunks).toEqual([[1, 2], [3]]);
  });

  it("throws with the HTTP status only on failure", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi_test");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voice_test");
    const fetchFn = vi.fn(async () => new Response("secret account details", { status: 401 }));
    await expect(synthesizeUlawStream("x", () => {}, fetchFn)).rejects.toThrow(/HTTP 401/);
  });

  it("refuses to run unconfigured", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    await expect(synthesizeUlawStream("x", () => {})).rejects.toThrow(/not configured/);
  });

  // The phone path is on a < 1.5 s/turn budget: Flash v2.5 (~75ms), NOT the
  // multilingual model the file-rendering paths use. Regressing this to
  // ELEVENLABS_MODEL would silently blow the latency budget.
  it("uses Flash v2.5 by default, overridable per-deployment", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi_test");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voice_test");
    // The non-realtime var must NOT leak into this path.
    vi.stubEnv("ELEVENLABS_MODEL", "eleven_multilingual_v2");
    const seen: string[] = [];
    const fetchFn = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seen.push(JSON.parse(String(init?.body)).model_id);
      return new Response(new ReadableStream({ start: (c) => c.close() }), { status: 200 });
    });

    await synthesizeUlawStream("Salut", () => {}, fetchFn);
    vi.stubEnv("ELEVENLABS_TTS_MODEL_REALTIME", "eleven_flash_v2");
    await synthesizeUlawStream("Salut", () => {}, fetchFn);

    expect(seen).toEqual(["eleven_flash_v2_5", "eleven_flash_v2"]);
  });
});

// Invariant #6: every request carrying patient audio or text asks for zero
// retention. synthesizeMp3 was the one path that omitted it.
describe("zero retention on every TTS path", () => {
  it("sends enable_logging=false under ZRM, true without it", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi_test");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voice_test");
    const bodies: Record<string, unknown>[] = [];
    const fetchFn = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(new Uint8Array([0]), { status: 200 });
    });

    vi.stubEnv("ELEVENLABS_ZRM_CONFIRMED", "1");
    await synthesizeMp3("Salut", {}, fetchFn);
    vi.stubEnv("ELEVENLABS_ZRM_CONFIRMED", "");
    await synthesizeMp3("Salut", {}, fetchFn);

    expect(bodies.map((b) => b.enable_logging)).toEqual([false, true]);
  });
});
