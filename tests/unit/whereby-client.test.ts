import { afterEach, describe, expect, it, vi } from "vitest";

import { createMeeting, deleteMeeting, wherebyConfigured } from "@/lib/video/whereby";

// The Whereby REST client (#253; docs.whereby.com/reference/whereby-rest-api-reference):
// POST /v1/meetings with a required endDate, a locked «normal» room (direct
// between two participants) and the host URL; DELETE /v1/meetings/{id}.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("whereby client", () => {
  it("is configured only with an API key", () => {
    vi.stubEnv("WHEREBY_API_KEY", "");
    expect(wherebyConfigured()).toBe(false);
    vi.stubEnv("WHEREBY_API_KEY", "k");
    expect(wherebyConfigured()).toBe(true);
  });

  it("creates a locked normal room with the host URL", async () => {
    vi.stubEnv("WHEREBY_API_KEY", "secret-key");
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          meetingId: "123",
          roomUrl: "https://neuralmed.whereby.com/tc-abc",
          hostRoomUrl: "https://neuralmed.whereby.com/tc-abc?roomKey=xyz",
          endDate: "2026-11-06T08:30:00.000Z",
        }),
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const end = new Date("2026-11-06T08:30:00.000Z");
    const m = await createMeeting({ endDate: end, prefix: "tc" });
    expect(m).toEqual({
      meetingId: "123",
      roomUrl: "https://neuralmed.whereby.com/tc-abc",
      hostRoomUrl: "https://neuralmed.whereby.com/tc-abc?roomKey=xyz",
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.whereby.dev/v1/meetings");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret-key");
    expect(JSON.parse(init.body as string)).toEqual({
      endDate: "2026-11-06T08:30:00.000Z",
      isLocked: true,
      roomMode: "normal",
      roomNamePrefix: "tc",
      fields: ["hostRoomUrl"],
    });
  });

  it("throws on a refusal, without the key in the message", async () => {
    vi.stubEnv("WHEREBY_API_KEY", "secret-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 401 })));
    await expect(createMeeting({ endDate: new Date(), prefix: "tc" })).rejects.toThrow(/Whereby 401/);
    await expect(createMeeting({ endDate: new Date(), prefix: "tc" })).rejects.not.toThrow(/secret-key/);
  });

  it("deletes a meeting; a meeting already gone is fine", async () => {
    vi.stubEnv("WHEREBY_API_KEY", "secret-key");
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(deleteMeeting("123")).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.whereby.dev/v1/meetings/123");
    expect(init.method).toBe("DELETE");
  });
});
