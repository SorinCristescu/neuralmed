import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Live transfer of a receptionist call to the assistant's mobile, and the
// hang-up after a goodbye (docs/plans/receptie-ai-v2.md §4.7).

const transfer = vi.hoisted(() => ({ clear: vi.fn(async () => undefined), start: vi.fn() }));
vi.mock("@/features/voice/server/transfer", async (orig) => ({
  ...(await orig<typeof import("@/features/voice/server/transfer")>()),
  clearPendingTransfer: transfer.clear,
  startTransfer: transfer.start,
}));
const voice = vi.hoisted(() => ({ utterance: vi.fn(), open: vi.fn(), close: vi.fn(), interrupted: vi.fn(async () => undefined) }));
vi.mock("@/features/reception/server/voiceAgent", () => ({
  handleVoiceUtterance: voice.utterance,
  openVoiceCall: voice.open,
  closeVoiceCall: voice.close,
  markLastReplyInterrupted: voice.interrupted,
}));
vi.mock("@/lib/voice/usage", () => ({ recordVoiceUsage: vi.fn(async () => undefined) }));

import { transferTwiml, whisperTwiml, TRANSFER_TIMEOUT_S } from "@/features/voice/server/transfer";
import { StreamSession } from "@/features/voice/stream-session";
import { connectStreamTwiml } from "@/lib/messaging/voice";
import { POST as turnPOST } from "@/app/api/voice/turn/route";
import { POST as transferPOST } from "@/app/api/webhooks/twilio/transfer/route";

const PRACTICE = "3f2c1a7e-1b2c-4d5e-8f90-1234567890ab";
const CONV = "4a2c1a7e-1b2c-4d5e-8f90-1234567890ab";
const CALL_SID = `CA${"b".repeat(32)}`;

describe("transfer TwiML", () => {
  it("dials the transfer number for 20 s from the cabinet's number, whispering first", () => {
    const xml = transferTwiml({
      to: "+40722111222",
      callerId: "+40373804011",
      actionUrl: "https://app/api/webhooks/twilio/transfer?p=1&c=2",
      whisperUrl: "https://app/api/webhooks/twilio/whisper?p=1&c=2",
    });
    expect(TRANSFER_TIMEOUT_S).toBe(20);
    expect(xml).toContain(`<Dial timeout="20" callerId="+40373804011"`);
    expect(xml).toContain(`action="https://app/api/webhooks/twilio/transfer?p=1&amp;c=2"`);
    expect(xml).toContain(`<Number url="https://app/api/webhooks/twilio/whisper?p=1&amp;c=2" method="POST">+40722111222</Number>`);
  });

  it("whispers the summary to the colleague, escaped", () => {
    expect(whisperTwiml("Ion vrea o rețetă <urgent>")).toContain(
      "Apel transferat de la recepția automată. Ion vrea o rețetă &lt;urgent&gt;",
    );
    expect(whisperTwiml(null)).toContain("Apel transferat de la recepția automată.</Say>");
  });

  it("a resumed stream carries resume=1 and the relay reads it", () => {
    const xml = connectStreamTwiml({ streamUrl: "wss://r/stream/k", practiceId: PRACTICE, callSid: CALL_SID, callerPhone: "+40700000001", resume: true });
    expect(xml).toContain(`<Parameter name="resume" value="1"/>`);
    let start: { resume?: boolean } | null = null;
    const s = new StreamSession({ onStart: (x) => (start = x) });
    s.handleMessage(JSON.stringify({ event: "start", start: { streamSid: "MZ1", callSid: CALL_SID, customParameters: { practiceId: PRACTICE, callerPhone: "+40700000001", resume: "1" } } }));
    expect(start).toMatchObject({ resume: true });
  });
});

describe("voice turn route", () => {
  beforeEach(() => vi.stubEnv("VOICE_RELAY_SECRET", "s3cret"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });
  const post = (body: unknown) =>
    turnPOST(
      new Request("https://app/api/voice/turn", {
        method: "POST",
        headers: { authorization: "Bearer s3cret", "content-type": "application/json" },
        body: JSON.stringify(body),
      }) as never,
    );
  const base = { practiceId: PRACTICE, callSid: CALL_SID, callerPhone: "+40700000001" };

  it("tells the relay to hang up after the goodbye", async () => {
    voice.utterance.mockResolvedValue({ reply: "O zi bună!", urgent: false, action: { type: "hangup" } });
    const res = await (await post({ event: "utterance", ...base, transcript: "nu, mulțumesc", seq: 3 })).json();
    expect(res).toMatchObject({ reply: "O zi bună!", hangup: true, transfer: false });
  });

  it("tells the relay to transfer, then redirects the call on the transfer event", async () => {
    voice.utterance.mockResolvedValue({ reply: "Vă fac legătura…", urgent: false, action: { type: "transfer", to: "+40722111222", summary: "x" } });
    const res = await (await post({ event: "utterance", ...base, transcript: "vreau un om", seq: 4 })).json();
    expect(res).toMatchObject({ transfer: true, hangup: false });
    transfer.start.mockResolvedValue({ ok: true });
    const t = await (await post({ event: "transfer", ...base })).json();
    expect(transfer.start).toHaveBeenCalledWith(base);
    expect(t).toMatchObject({ transferred: true });
  });

  it("records which words of a cut reply were heard", async () => {
    await post({ event: "interrupted", ...base, heard: "Avem liber joi la nouă," });
    expect(voice.interrupted).toHaveBeenCalledWith(base, "Avem liber joi la nouă,");
  });

  it("opens a resumed call without a new greeting", async () => {
    voice.open.mockResolvedValue({ opening: "Colegul meu nu a putut răspunde acum.", voiceId: null });
    await post({ event: "start", ...base, resume: true });
    expect(voice.open).toHaveBeenCalledWith(base, { resume: true });
  });
});

describe("transfer result webhook", () => {
  const TOKEN = "tw-token";
  const URL_ = `https://app.example/api/webhooks/twilio/transfer?p=${PRACTICE}&c=${CONV}`;
  beforeEach(() => {
    vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN);
    vi.stubEnv("VOICE_STREAM_URL", "wss://relay.example/stream");
    vi.stubEnv("VOICE_STREAM_SECRET", "k");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });
  const signed = (params: Record<string, string>) => {
    const data = URL_ + Object.keys(params).sort().map((k) => k + params[k]).join("");
    const signature = createHmac("sha1", TOKEN).update(data, "utf8").digest("base64");
    return new Request(URL_, {
      method: "POST",
      headers: { "x-twilio-signature": signature, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    }) as never;
  };

  it("nobody answered → back to the receptionist (resume), pending transfer cleared", async () => {
    const res = await transferPOST(signed({ CallSid: CALL_SID, From: "+40721000000", DialCallStatus: "no-answer" }));
    const xml = await res.text();
    expect(transfer.clear).toHaveBeenCalledWith(PRACTICE, CONV);
    expect(xml).toContain("<Connect><Stream");
    expect(xml).toContain(`<Parameter name="resume" value="1"/>`);
  });

  it("answered → the call ends when they hang up", async () => {
    const xml = await (await transferPOST(signed({ CallSid: CALL_SID, From: "+40721000000", DialCallStatus: "completed" }))).text();
    expect(xml).toContain("<Hangup/>");
  });

  it("rejects an unsigned request", async () => {
    const res = await transferPOST(new Request(URL_, { method: "POST", body: new URLSearchParams({ DialCallStatus: "no-answer" }) }) as never);
    expect(res.status).toBe(401);
  });
});

describe("task label for reception handoffs", async () => {
  const { taskLabel } = await import("@/components/features/tasks/TaskList");
  it("names phone messages and phone calls apart; older handoffs get the generic label", () => {
    expect(taskLabel({ source: "reception_handoff", detail: { kind: "message", channel: "voice", urgent: true } })).toBe(
      "URGENT · Mesaj de la recepția telefonică — sunați pacientul",
    );
    expect(taskLabel({ source: "reception_handoff", detail: { channel: "voice" } })).toBe("Apel de preluat de la recepția telefonică");
    expect(taskLabel({ source: "reception_handoff", detail: { channel: "whatsapp" } })).toBe("Pacient de preluat de la recepția AI");
  });

  it("names late arrivals, complaints and message topics", () => {
    expect(
      taskLabel({
        source: "reception_handoff",
        detail: { kind: "late", minutesLate: 20, startsAtLocal: "azi la 14:00", physicianName: "Dr. Ionescu", urgent: true },
      }),
    ).toBe("URGENT · Pacientul întârzie 20 min — azi la 14:00, Dr. Ionescu");
    expect(taskLabel({ source: "reception_handoff", detail: { kind: "complaint", channel: "voice" } })).toBe(
      "Reclamație de la recepția telefonică — sunați pacientul",
    );
    expect(taskLabel({ source: "reception_handoff", detail: { kind: "message", topic: "rețetă" } })).toBe(
      "Mesaj (rețetă) de la recepția telefonică — sunați pacientul",
    );
  });
});
