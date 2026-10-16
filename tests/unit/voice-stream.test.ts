import { afterEach, describe, expect, it } from "vitest";

import {
  authorizeStreamRequest,
  connectStreamTwiml,
  sayUnavailableTwiml,
  voiceStreamUrl,
  VOICE_UNAVAILABLE_RO,
} from "@/lib/messaging/voice";
import { StreamSession, type StreamStart } from "@/features/voice/stream-session";

// TASK-072: TwiML answers and the Media Streams frame protocol.

// The relay sits on a public hostname, so the stream URL carries the only
// credential Twilio can transport. These guard both ends of that contract.
describe("stream secret", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it("appends the secret to the stream URL, escaped", () => {
    process.env.VOICE_STREAM_URL = "wss://relay.example/stream";
    process.env.VOICE_STREAM_SECRET = "s3cret/value";
    expect(voiceStreamUrl()).toBe("wss://relay.example/stream?k=s3cret%2Fvalue");
    process.env.VOICE_STREAM_URL = "wss://relay.example/stream?x=1";
    expect(voiceStreamUrl()).toContain("?x=1&k=");
  });

  it("accepts only the exact secret", () => {
    process.env.VOICE_STREAM_SECRET = "abcdef";
    expect(authorizeStreamRequest("/stream?k=abcdef")).toBe(true);
    expect(authorizeStreamRequest("/stream?k=abcde")).toBe(false);
    expect(authorizeStreamRequest("/stream?k=abcdeg")).toBe(false);
    expect(authorizeStreamRequest("/stream")).toBe(false);
    expect(authorizeStreamRequest(undefined)).toBe(false);
  });

  it("fails closed when no secret is configured", () => {
    delete process.env.VOICE_STREAM_SECRET;
    expect(authorizeStreamRequest("/stream?k=anything")).toBe(false);
  });
});

describe("voice TwiML", () => {
  it("connects the stream with practice/call parameters, XML-escaped", () => {
    const xml = connectStreamTwiml({
      streamUrl: "wss://relay.example/stream?x=1&y=2",
      practiceId: "p-1",
      callSid: "CAabc",
      callerPhone: "+40740000001",
    });
    expect(xml).toContain('<Connect><Stream url="wss://relay.example/stream?x=1&amp;y=2">');
    expect(xml).toContain('<Parameter name="practiceId" value="p-1"/>');
    expect(xml).toContain('<Parameter name="callSid" value="CAabc"/>');
    expect(xml).toContain('<Parameter name="callerPhone" value="+40740000001"/>');
  });

  it("the unavailable answer says RO copy and hangs up", () => {
    const xml = sayUnavailableTwiml();
    expect(xml).toContain('language="ro-RO"');
    expect(xml).toContain("WhatsApp");
    expect(xml).toContain("<Hangup/>");
    expect(VOICE_UNAVAILABLE_RO).not.toMatch(/[&<>]/); // TwiML-safe copy
  });
});

describe("StreamSession", () => {
  const startFrame = JSON.stringify({
    event: "start",
    start: {
      streamSid: "MZ123",
      callSid: "CAxyz",
      customParameters: {
        practiceId: "p-9",
        callSid: "CAxyz",
        callerPhone: "+40712345678",
      },
    },
  });

  it("parses start → media → stop with hooks", () => {
    const events: string[] = [];
    let started: StreamStart | null = null;
    const audio: Buffer[] = [];
    const s = new StreamSession({
      onStart: (st) => {
        started = st;
        events.push("start");
      },
      onAudio: (c) => {
        audio.push(c);
        events.push("audio");
      },
      onStop: () => events.push("stop"),
    });

    s.handleMessage(JSON.stringify({ event: "connected" }));
    s.handleMessage(startFrame);
    s.handleMessage(
      JSON.stringify({ event: "media", media: { payload: Buffer.from("abc").toString("base64") } }),
    );
    s.handleMessage(JSON.stringify({ event: "stop" }));
    // Audio after stop is dropped.
    s.handleMessage(
      JSON.stringify({ event: "media", media: { payload: Buffer.from("zzz").toString("base64") } }),
    );

    expect(events).toEqual(["start", "audio", "stop"]);
    expect(started!).toMatchObject({
      streamSid: "MZ123",
      callSid: "CAxyz",
      practiceId: "p-9",
      callerPhone: "+40712345678",
    });
    expect(audio[0].toString()).toBe("abc");
  });

  it("outbound frames need the streamSid from start; garbage frames are ignored", () => {
    const s = new StreamSession();
    expect(s.outboundMediaFrame(Buffer.from("x"))).toBeNull(); // before start
    expect(s.clearFrame()).toBeNull();
    s.handleMessage("not json {{{"); // must not throw
    s.handleMessage(startFrame);
    const frame = JSON.parse(s.outboundMediaFrame(Buffer.from("hello"))!);
    expect(frame).toEqual({
      event: "media",
      streamSid: "MZ123",
      media: { payload: Buffer.from("hello").toString("base64") },
    });
    expect(JSON.parse(s.clearFrame()!)).toEqual({ event: "clear", streamSid: "MZ123" });
  });
});
