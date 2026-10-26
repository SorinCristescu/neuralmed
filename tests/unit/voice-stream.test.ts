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

  // Twilio's <Stream url> does not support query strings (docs: "pass
  // custom key value pairs with <Parameter>"): a ?k= secret never reached the
  // relay and every live call failed with error 31920. The secret rides in
  // the PATH, which Twilio keeps.
  it("puts the secret in the stream URL path, escaped, never in a query", () => {
    process.env.VOICE_STREAM_URL = "wss://relay.example/stream";
    process.env.VOICE_STREAM_SECRET = "s3cret/value";
    expect(voiceStreamUrl()).toBe("wss://relay.example/stream/s3cret%2Fvalue");
    process.env.VOICE_STREAM_URL = "wss://relay.example/stream/";
    expect(voiceStreamUrl()).toBe("wss://relay.example/stream/s3cret%2Fvalue");
    expect(voiceStreamUrl()).not.toContain("?");
  });

  it("accepts only the exact secret, on the stream path", () => {
    process.env.VOICE_STREAM_SECRET = "abcdef";
    expect(authorizeStreamRequest("/stream/abcdef")).toBe(true);
    expect(authorizeStreamRequest("/stream/abcde")).toBe(false);
    expect(authorizeStreamRequest("/stream/abcdeg")).toBe(false);
    expect(authorizeStreamRequest("/stream/abcdef/extra")).toBe(false);
    expect(authorizeStreamRequest("/other/abcdef")).toBe(false);
    expect(authorizeStreamRequest("/stream")).toBe(false);
    expect(authorizeStreamRequest(undefined)).toBe(false);
  });

  it("decodes an escaped secret from the path", () => {
    process.env.VOICE_STREAM_SECRET = "s3cret/value";
    expect(authorizeStreamRequest("/stream/s3cret%2Fvalue")).toBe(true);
  });

  it("fails closed when no secret is configured", () => {
    delete process.env.VOICE_STREAM_SECRET;
    expect(authorizeStreamRequest("/stream/anything")).toBe(false);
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
    // No WhatsApp any more (ADR-0002): the caller is asked to call again.
    expect(xml).not.toMatch(/whatsapp/i);
    expect(xml).toContain("reveniți");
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
