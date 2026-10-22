import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Platform → Clienți: Voce / WhatsApp switches (0103). Off means nothing
// reaches Twilio for that cabinet: calls are rejected unanswered, messages are
// never handed to the transport. The demo reads its one row from production.

const sw = vi.hoisted(() => ({
  enabled: vi.fn<(practiceId: string, service: "voice" | "whatsapp") => Promise<boolean>>(),
  demo: vi.fn<() => Promise<{ voice: boolean; whatsapp: boolean }>>(),
}));
const demo = vi.hoisted(() => ({ on: false }));
const routing = vi.hoisted(() => ({ resolve: vi.fn<(from: string) => Promise<string | null>>() }));
const telephony = vi.hoisted(() => ({ byNumber: vi.fn() }));

vi.mock("@/features/platform/serviceSwitches", async (orig) => ({
  ...(await orig<typeof import("@/features/platform/serviceSwitches")>()),
  serviceEnabled: sw.enabled,
  demoSwitches: sw.demo,
}));
vi.mock("@/lib/demo/mode", async (orig) => ({
  ...(await orig<typeof import("@/lib/demo/mode")>()),
  isDemo: () => demo.on,
}));
vi.mock("@/features/demo/server/callerRouting", async (orig) => ({
  ...(await orig<typeof import("@/features/demo/server/callerRouting")>()),
  resolveDemoCabinetByCaller: routing.resolve,
}));
vi.mock("@/features/reception/server/telephony", async (orig) => ({
  ...(await orig<typeof import("@/features/reception/server/telephony")>()),
  resolveCabinetByNumber: telephony.byNumber,
}));

import { POST } from "@/app/api/webhooks/twilio/voice/route";
import { parseServiceSwitches } from "@/features/platform/serviceSwitchesShape";
import { sendPracticeWhatsApp } from "@/features/reception/server/messages";

const PRACTICE = "0b6f8f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

describe("parseServiceSwitches", () => {
  it("takes exactly two booleans", () => {
    expect(parseServiceSwitches({ voice: false, whatsapp: true })).toEqual({ voice: false, whatsapp: true });
    expect(parseServiceSwitches({ voice: "false", whatsapp: true })).toBeNull();
    expect(parseServiceSwitches({ voice: true })).toBeNull();
    expect(parseServiceSwitches(null)).toBeNull();
  });
});

describe("sendPracticeWhatsApp with «WhatsApp» off", () => {
  it("never hands the message to Twilio", async () => {
    sw.enabled.mockResolvedValue(false);
    const transport = vi.fn();
    const sent = await sendPracticeWhatsApp(
      { practiceId: PRACTICE, fromNumber: "+40310000000", patientPhone: "+40721000000", body: "Vă reamintim…" },
      transport,
    );
    expect(sent).toBe(false);
    expect(transport).not.toHaveBeenCalled();
    expect(sw.enabled).toHaveBeenCalledWith(PRACTICE, "whatsapp");
  });
});

describe("voice webhook with «Voce» off", () => {
  const TOKEN = "test-auth-token";
  const URL_ = "https://neuralmed.io/api/webhooks/twilio/voice";
  const call = { CallSid: "CA" + "a".repeat(32), From: "+40799999999", To: "+40373804011" };

  function signedCall(params: Record<string, string>) {
    const data = URL_ + Object.keys(params).sort().map((k) => k + params[k]).join("");
    const signature = createHmac("sha1", TOKEN).update(data, "utf8").digest("base64");
    return new Request(URL_, {
      method: "POST",
      headers: { "x-twilio-signature": signature, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });
  }

  beforeEach(() => vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN));
  afterEach(() => {
    vi.unstubAllEnvs();
    sw.enabled.mockReset();
    sw.demo.mockReset();
    routing.resolve.mockReset();
    telephony.byNumber.mockReset();
    demo.on = false;
  });

  it("rejects a client's call before answering it", async () => {
    telephony.byNumber.mockResolvedValue({ practiceId: PRACTICE });
    sw.enabled.mockResolvedValue(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(signedCall(call) as any);
    const xml = await res.text();
    expect(res.status).toBe(200);
    expect(xml).toContain("<Reject");
    expect(xml).not.toContain("<Stream");
    expect(xml).not.toContain("<Say");
    expect(sw.enabled).toHaveBeenCalledWith(PRACTICE, "voice");
  });

  it("rejects every demo call while the demo's «Voce» is off, without looking up a cabinet", async () => {
    demo.on = true;
    sw.demo.mockResolvedValue({ voice: false, whatsapp: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(signedCall(call) as any);
    expect(await res.text()).toContain("<Reject");
    expect(routing.resolve).not.toHaveBeenCalled();
  });
});

describe("demoSwitches (the demo deployment reading production)", () => {
  afterEach(async () => {
    const { resetDemoSwitchCache } = await vi.importActual<typeof import("@/features/platform/serviceSwitches")>(
      "@/features/platform/serviceSwitches",
    );
    resetDemoSwitchCache();
  });

  it("reads production's row, then keeps it 30 s", async () => {
    const { demoSwitches } = await vi.importActual<typeof import("@/features/platform/serviceSwitches")>(
      "@/features/platform/serviceSwitches",
    );
    const fetchFn = vi.fn(async () => Response.json({ voice: false, whatsapp: true }));
    expect(await demoSwitches(fetchFn as unknown as typeof fetch, 1_000)).toEqual({ voice: false, whatsapp: true });
    expect(await demoSwitches(fetchFn as unknown as typeof fetch, 20_000)).toEqual({ voice: false, whatsapp: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toMatch(/\/api\/service-switches\/demo$/);
  });

  it("keeps the last known value when production cannot be reached", async () => {
    const { demoSwitches } = await vi.importActual<typeof import("@/features/platform/serviceSwitches")>(
      "@/features/platform/serviceSwitches",
    );
    const ok = vi.fn(async () => Response.json({ voice: false, whatsapp: false }));
    await demoSwitches(ok as unknown as typeof fetch, 0);
    const down = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await demoSwitches(down as unknown as typeof fetch, 60_000)).toEqual({ voice: false, whatsapp: false });
  });
});
