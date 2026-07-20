import { describe, expect, it } from "vitest";

import {
  connectStreamTwiml,
  sayUnavailableTwiml,
  VOICE_UNAVAILABLE_RO,
} from "@/lib/messaging/voice";
import { StreamSession, type StreamStart } from "@/features/voice/stream-session";

// TASK-072: TwiML answers and the Media Streams frame protocol.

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
