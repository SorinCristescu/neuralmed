import { afterEach, describe, expect, it, vi } from "vitest";

import { transcribeOnce } from "@/lib/stt/scribe-batch";
import { synthesizeMp3 } from "@/lib/messaging/tts";

// TASK-104: the push-to-talk plumbing — one-shot Romanian transcription and
// mp3 synthesis — against fake fetches.

afterEach(() => vi.unstubAllEnvs());

describe("transcribeOnce", () => {
  it("posts the audio to the prerecorded endpoint (ro) and reads the transcript", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "el_test");
    const fetchFn = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toContain("/v1/speech-to-text");
      expect((init?.headers as Record<string, string>)["xi-api-key"]).toBe("el_test");
      // Audio + params ride in multipart form data, not the query string.
      const form = init?.body as FormData;
      expect(form.get("language_code")).toBe("ro");
      expect(form.get("file")).toBeInstanceOf(Blob);
      return new Response(JSON.stringify({ text: "ce program am azi" }), {
        status: 200,
      });
    });
    const text = await transcribeOnce(Buffer.from("audio"), "audio/webm", fetchFn);
    expect(text).toBe("ce program am azi");
  });

  it("throws with the HTTP status only on failure", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "el_test");
    const fetchFn = vi.fn(async () => new Response("account details", { status: 401 }));
    await expect(transcribeOnce(Buffer.from("x"), "audio/webm", fetchFn)).rejects.toThrow(
      /HTTP 401/,
    );
  });
});

describe("synthesizeMp3", () => {
  it("uses the member's voice override and returns the audio bytes", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi_test");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "default_voice");
    const fetchFn = vi.fn(async (url: RequestInfo | URL) => {
      expect(String(url)).toContain("/text-to-speech/custom_voice?");
      expect(String(url)).toContain("mp3_44100_128");
      return new Response(new Uint8Array([7, 8, 9]), { status: 200 });
    });
    const mp3 = await synthesizeMp3("Salut", { voiceId: "custom_voice" }, fetchFn);
    expect([...mp3]).toEqual([7, 8, 9]);
  });

  it("falls back to the default voice when no override is set", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi_test");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "default_voice");
    const fetchFn = vi.fn(async (url: RequestInfo | URL) => {
      expect(String(url)).toContain("/text-to-speech/default_voice?");
      return new Response(new Uint8Array([1]), { status: 200 });
    });
    await synthesizeMp3("Salut", { voiceId: null }, fetchFn);
    expect(fetchFn).toHaveBeenCalledOnce();
  });
});
