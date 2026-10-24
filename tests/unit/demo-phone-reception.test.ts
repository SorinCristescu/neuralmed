import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Demo phone reception (docs/plans/demo-receptie-vocala.md): one shared
// Twilio number, the cabinet chosen by the CALLER's phone.

const routing = vi.hoisted(() => ({ resolve: vi.fn<(from: string) => Promise<string | null>>() }));
const demo = vi.hoisted(() => ({ on: true }));

vi.mock("@/features/demo/server/callerRouting", async (orig) => ({
  ...(await orig<typeof import("@/features/demo/server/callerRouting")>()),
  resolveDemoCabinetByCaller: routing.resolve,
}));
// The platform's «Voce» switch for the demo is on (0103); it is read from
// production over HTTP, which a unit test must not do.
vi.mock("@/features/platform/serviceSwitches", async (orig) => ({
  ...(await orig<typeof import("@/features/platform/serviceSwitches")>()),
  demoSwitches: async () => ({ voice: true, whatsapp: true }),
}));
vi.mock("@/lib/demo/mode", async (orig) => ({
  ...(await orig<typeof import("@/lib/demo/mode")>()),
  isDemo: () => demo.on,
}));

import { pickDemoCabinet } from "@/features/demo/server/callerRouting";
import { prospectMeta } from "@/features/demo/server/access";
import { committedBlock, confirmedReply } from "@/features/reception/server/agent";
import { demoVoiceDailyCalls } from "@/lib/demo/voiceCap";
import { DEMO_UNKNOWN_CALLER_RO } from "@/lib/messaging/voice";
import { POST } from "@/app/api/webhooks/twilio/voice/route";

describe("pickDemoCabinet", () => {
  const active = (keys: string[]) => async (k: string) => keys.includes(k);

  it("routes to the newest cabinet whose owner is still active", async () => {
    const id = await pickDemoCabinet(
      [
        { practiceId: "expired", ownerKey: "prospect:user_old" },
        { practiceId: "live", ownerKey: "prospect:user_new" },
      ],
      active(["prospect:user_new"]),
    );
    expect(id).toBe("live");
  });

  it("never routes into a retired or ownerless cabinet", async () => {
    const id = await pickDemoCabinet(
      [
        { practiceId: "retired", ownerKey: "retired:abc" },
        { practiceId: "orphan", ownerKey: null },
      ],
      async () => true,
    );
    expect(id).toBeNull();
  });

  it("returns null when no owner is active", async () => {
    expect(await pickDemoCabinet([{ practiceId: "p", ownerKey: "prospect:u" }], async () => false)).toBeNull();
  });
});

describe("demoVoiceDailyCalls", () => {
  it("defaults to 20 and honours a valid override", () => {
    expect(demoVoiceDailyCalls({})).toBe(20);
    expect(demoVoiceDailyCalls({ DEMO_VOICE_DAILY_CALLS: "5" })).toBe(5);
    expect(demoVoiceDailyCalls({ DEMO_VOICE_DAILY_CALLS: "0" })).toBe(0);
  });

  it("ignores garbage", () => {
    expect(demoVoiceDailyCalls({ DEMO_VOICE_DAILY_CALLS: "lots" })).toBe(20);
    expect(demoVoiceDailyCalls({ DEMO_VOICE_DAILY_CALLS: "-3" })).toBe(20);
    expect(demoVoiceDailyCalls({ DEMO_VOICE_DAILY_CALLS: " " })).toBe(20);
  });
});

describe("committedBlock", () => {
  it("tells the model a code-committed action is real, without the question", () => {
    const block = committedBlock(["Deci: Ion Pop, consultație, cu Dr. Ionescu, luni la 14:00. Confirmați?"]);
    expect(block).toContain("- Deci: Ion Pop, consultație, cu Dr. Ionescu, luni la 14:00");
    expect(block).not.toContain("Confirmați?");
    expect(block).toMatch(/Nu spune că nu s-au făcut/);
  });
});

describe("confirmedReply", () => {
  it("says a reschedule was done in the past tense", () => {
    expect(confirmedReply("Mut programarea de la luni la marți. Confirmați?", { emailed: false })).toBe(
      "Gata, am mutat programarea de la luni la marți. Vă mai pot ajuta cu ceva?",
    );
  });

  const summary = "Deci: Ion Pop, consultație, cu Dr. Ionescu, marți la 09:30. Confirmați?";

  it("promises the e-mail only when the confirmation was actually sent (ticket #69)", () => {
    expect(confirmedReply(summary, { emailed: true })).toBe(
      "Gata, v-am programat: Ion Pop, consultație, cu Dr. Ionescu, marți la 09:30. Primiți confirmarea pe email. Vă mai pot ajuta cu ceva?",
    );
  });

  it("makes no promise when nothing was sent (demo, cancellation, no e-mail on the Fișa)", () => {
    expect(confirmedReply(summary, { emailed: false })).not.toContain("confirmarea");
    expect(confirmedReply(summary, { emailed: false })).not.toContain("WhatsApp");
    expect(confirmedReply("Anulez programarea. Sunteți sigur?", { emailed: false })).toBe(
      "Gata, am anulat programarea. Vă mai pot ajuta cu ceva?",
    );
  });
});

describe("prospectMeta", () => {
  const row = { id: "acc-1", expiresAt: new Date("2026-11-04T00:00:00Z") };
  const granted = new Date("2026-10-21T00:00:00Z");

  it("carries the request phone for the demo's call routing", () => {
    expect(prospectMeta(row, granted, "+40721111222")).toEqual({
      kind: "prospect",
      accessId: "acc-1",
      expiresAt: "2026-11-04T00:00:00.000Z",
      grantedAt: "2026-10-21T00:00:00.000Z",
      phone: "+40721111222",
    });
  });

  it("omits the phone when there is none", () => {
    expect(prospectMeta(row, granted)).not.toHaveProperty("phone");
  });
});

describe("voice webhook on the demo deployment", () => {
  const TOKEN = "test-auth-token";
  const URL_ = "https://demo.neuralmed.io/api/webhooks/twilio/voice";

  function signedCall(params: Record<string, string>) {
    const data = URL_ + Object.keys(params).sort().map((k) => k + params[k]).join("");
    const signature = createHmac("sha1", TOKEN).update(data, "utf8").digest("base64");
    const body = new URLSearchParams(params);
    return new Request(URL_, {
      method: "POST",
      headers: { "x-twilio-signature": signature, "content-type": "application/x-www-form-urlencoded" },
      body,
    });
  }

  const call = {
    CallSid: "CA" + "a".repeat(32),
    From: "+40799999999",
    To: "+40373804011",
  };

  beforeEach(() => {
    vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN);
    demo.on = true;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    routing.resolve.mockReset();
  });

  it("tells an unknown caller how to join and hangs up, without touching any cabinet", async () => {
    routing.resolve.mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(signedCall(call) as any);
    const xml = await res.text();
    expect(res.status).toBe(200);
    expect(routing.resolve).toHaveBeenCalledWith("+40799999999");
    expect(xml).toContain("Acest număr este pentru demonstrația NeuralMed");
    expect(xml).toContain(DEMO_UNKNOWN_CALLER_RO.slice(0, 40));
    expect(xml).toContain("<Hangup/>");
    expect(xml).not.toContain("<Stream");
  });
});

describe("confirmedReply with the new-patient form step", () => {
  const followUp = "Fiind prima consultație… Folosiți WhatsApp pe numărul de pe care sunați acum?";

  it("ends on the form question instead of the closing question", () => {
    const line = confirmedReply("Deci: Ion Pop, consultație, luni la 14:00. Confirmați?", { emailed: false, followUp });
    expect(line).toBe(`Gata, v-am programat: Ion Pop, consultație, luni la 14:00. ${followUp}`);
  });

  it("keeps the e-mail promise before the form question", () => {
    const line = confirmedReply("Deci: Ion Pop, consultație, luni la 14:00. Confirmați?", { emailed: true, followUp });
    expect(line).toBe(`Gata, v-am programat: Ion Pop, consultație, luni la 14:00. Primiți confirmarea pe email. ${followUp}`);
  });
});
