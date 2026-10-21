import { beforeEach, describe, expect, it, vi } from "vitest";

// Every reception-lab action refuses callers without the `reception`
// capability, before touching the agent, the database or the TTS.

const ctx = vi.fn();
vi.mock("@/lib/auth/platform-context", () => ({ getPlatformContext: () => ctx() }));

const forbidden = new Proxy(
  {},
  {
    get: (_t, key) =>
      key === "then" ? undefined : vi.fn(async () => {
        throw new Error(`reached: ${String(key)}`);
      }),
  },
);
vi.mock("@/features/reception/server/voiceAgent", () => forbidden);
vi.mock("@/lib/messaging/tts", () => forbidden);
vi.mock("@/lib/db/tier1/client", () => ({ db1: forbidden }));
vi.mock("@/features/reception/server/agent", () => forbidden);
vi.mock("@/features/reception/config/store", () => forbidden);
vi.mock("@/features/schedule/server/appointments", () => forbidden);
vi.mock("@/lib/db/session", () => forbidden);

const actions = await import("@/features/reception-lab/server/labActions");

const CALL = { callSid: `CA${"a".repeat(32)}`, phone: "+40700000001" };
const CALLS: [string, unknown[]][] = [
  ["labStart", []],
  ["labSay", [{ call: CALL, seq: 1, text: "Bună ziua", lastReply: null }]],
  ["labEnd", [{ call: CALL }]],
  ["labSpeak", [{ text: "Bună ziua" }]],
  ["labPrompt", []],
  ["labAppointments", []],
  ["labReset", []],
  ["labResumeAfterTransfer", [{ call: CALL, source: "active" }]],
];

beforeEach(() => ctx.mockReset());

describe("reception lab actions guard", () => {
  it("covers every exported action", () => {
    expect(Object.keys(actions).sort()).toEqual(CALLS.map(([n]) => n).sort());
  });

  for (const [who, value] of [
    ["signed-out", null],
    ["marketer", { clerkUserId: "u", isSuperAdmin: false, platformRole: "marketer" }],
    ["sales", { clerkUserId: "u", isSuperAdmin: false, platformRole: "sales" }],
    ["financial", { clerkUserId: "u", isSuperAdmin: false, platformRole: "financial" }],
  ] as const) {
    it(`refuses ${who}`, async () => {
      ctx.mockResolvedValue(value);
      for (const [name, args] of CALLS) {
        const fn = (actions as Record<string, (...a: unknown[]) => Promise<{ ok: boolean }>>)[name];
        expect((await fn(...args)).ok, name).toBe(false);
      }
    });
  }

  it("refuses a superAdmin when no test cabinet is configured, without opening a call", async () => {
    ctx.mockResolvedValue({ clerkUserId: "u", isSuperAdmin: true, platformRole: null });
    vi.stubEnv("RECEPTION_TEST_PRACTICE_ID", "");
    const res = await actions.labStart();
    expect(res.ok).toBe(false);
    vi.unstubAllEnvs();
  });
});
