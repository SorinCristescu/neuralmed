import { afterEach, describe, expect, it, vi } from "vitest";

import { parseSttMessage, scribeRealtimeUrl } from "@/lib/stt/scribe-realtime";
import { frameUlaw, synthesizeUlawStream } from "@/lib/messaging/tts";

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
});
