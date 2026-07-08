import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// The live typed-name TTS route. Its whole reason to exist is guarding the
// ElevenLabs key + budget: it must stay silent when unconfigured, reject
// junk names, and never call ElevenLabs twice for the same name.

function post(body: unknown, ip = "10.0.0.1"): NextRequest {
  return new NextRequest("http://localhost/api/tts", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

async function loadRoute() {
  vi.resetModules();
  return import("@/app/api/tts/route");
}

describe("POST /api/tts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("returns 204 (silent) when ElevenLabs is not configured", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "");
    const { POST } = await loadRoute();
    const res = await POST(post({ name: "Sofia" }));
    expect(res.status).toBe(204);
  });

  it("synthesizes a valid name once and serves repeats from cache", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "key");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voice");
    const fetchMock = vi.fn(
      async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { POST } = await loadRoute();
    const first = await POST(post({ name: "Sofia" }, "9.9.9.9"));
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("audio/mpeg");

    const second = await POST(post({ name: "sofia" }, "9.9.9.9"));
    expect(second.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1); // cache hit on the repeat
  });

  it("rejects a name that sanitizes to nothing pronounceable", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "key");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voice");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { POST } = await loadRoute();
    const res = await POST(post({ name: "123!" }, "8.8.8.8"));
    expect(res.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("propagates an ElevenLabs failure as 502", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "key");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voice");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 500 })),
    );

    const { POST } = await loadRoute();
    const res = await POST(post({ name: "Sofia" }, "7.7.7.7"));
    expect(res.status).toBe(502);
  });
});
