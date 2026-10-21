import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Tour narration (docs/plans/asistent-ghid-si-navigare.md, step 8): GET
// /api/assistant/tts reads ONE docs tour step, looked up on the server. No
// spoken-PHI opt-in is needed (it can only read documentation), and each step
// is synthesised and billed once.

const state = vi.hoisted(() => ({
  ctx: { practiceId: "p", memberId: "m", isAdmin: false, clinicalRole: "physician" } as Record<string, unknown> | null,
}));
vi.mock("@/lib/auth/context", () => ({ getPracticeContext: vi.fn(async () => state.ctx) }));
vi.mock("@/features/assistant/server/config", () => ({
  getAssistantConfig: vi.fn(async () => ({ spokenPhi: false, voiceId: "voice-1" })),
}));
const help = vi.hoisted(() => ({
  tourStepText: vi.fn(async (_ctx: unknown, i: { slug: string; index: number; step: number }) =>
    i.slug === "programari/confirmare" && i.index === 0 && i.step === 1 ? "Confirmați. Apăsați Confirmă." : null,
  ),
}));
vi.mock("@/features/assistant/server/tools.help", () => help);
const synth = vi.hoisted(() => vi.fn(async () => Buffer.from("mp3")));
vi.mock("@/lib/messaging/tts", () => ({ synthesizeMp3: synth }));
const usage = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/voice/usage", () => ({ recordVoiceUsage: usage }));

const { GET } = await import("@/app/api/assistant/tts/route");
const get = (query: string) => GET(new NextRequest(`https://app.test/api/assistant/tts?${query}`));

beforeEach(() => {
  state.ctx = { practiceId: "p", memberId: "m", isAdmin: false, clinicalRole: "physician" };
});

describe("GET /api/assistant/tts (tour narration)", () => {
  it("speaks a docs step without the spoken-PHI opt-in, and renders it once", async () => {
    const first = await get("doc=programari/confirmare&walk=0&step=1");
    expect(first.status).toBe(200);
    expect(first.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(synth).toHaveBeenCalledWith(expect.stringContaining("Confirmați"), { voiceId: "voice-1" });
    expect(usage).toHaveBeenCalledTimes(1);

    const again = await get("doc=programari/confirmare&walk=0&step=1");
    expect(again.status).toBe(200);
    expect(synth).toHaveBeenCalledTimes(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });

  it("speaks nothing it cannot find in the docs", async () => {
    expect((await get("doc=programari/confirmare&walk=0&step=9")).status).toBe(404);
    expect((await get("doc=../../secret&walk=0&step=0")).status).toBe(400);
    expect((await get("text=Ion%20Popescu")).status).toBe(400);
  });

  it("is for physicians only", async () => {
    state.ctx = { practiceId: "p", memberId: "m", isAdmin: true, clinicalRole: "receptionist" };
    expect((await get("doc=programari/confirmare&walk=0&step=1")).status).toBe(403);
  });
});
