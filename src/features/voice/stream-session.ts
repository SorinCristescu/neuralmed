// Twilio Media Streams frame protocol (TASK-072, FR-020). A pure session
// state machine over the JSON frames Twilio sends on the media WebSocket:
//   connected → start (stream metadata + our <Parameter> values) →
//   media* (base64 μ-law 8kHz chunks) → stop.
// Pure so the protocol handling is unit-testable; the WS shell
// (services/voice-relay) feeds frames in and forwards emitted audio out.
// TASK-073 plugs STT/TTS into the hooks.

export type StreamStart = {
  streamSid: string;
  callSid: string;
  practiceId: string;
  callerPhone: string;
  /** Back from a transfer nobody answered (the app speaks no new greeting). */
  resume?: boolean;
};

export type SessionHooks = {
  onStart?: (start: StreamStart) => void;
  // Raw inbound audio (μ-law 8kHz, base64-decoded) — STT consumes this.
  onAudio?: (chunk: Buffer) => void;
  onStop?: () => void;
};

type TwilioFrame = {
  event?: string;
  start?: {
    streamSid?: string;
    callSid?: string;
    customParameters?: Record<string, string>;
  };
  media?: { payload?: string };
};

export class StreamSession {
  start: StreamStart | null = null;
  stopped = false;

  constructor(private hooks: SessionHooks = {}) {}

  // Feed one raw WS message. Malformed frames are ignored (Twilio's
  // protocol is versioned; unknown events must not kill the call).
  handleMessage(raw: string): void {
    let frame: TwilioFrame;
    try {
      frame = JSON.parse(raw) as TwilioFrame;
    } catch {
      return;
    }
    switch (frame.event) {
      case "start": {
        const p = frame.start?.customParameters ?? {};
        this.start = {
          streamSid: frame.start?.streamSid ?? "",
          callSid: frame.start?.callSid ?? p.callSid ?? "",
          practiceId: p.practiceId ?? "",
          callerPhone: p.callerPhone ?? "",
          resume: p.resume === "1",
        };
        this.hooks.onStart?.(this.start);
        break;
      }
      case "media": {
        if (this.stopped || !frame.media?.payload) return;
        this.hooks.onAudio?.(Buffer.from(frame.media.payload, "base64"));
        break;
      }
      case "stop": {
        this.stopped = true;
        this.hooks.onStop?.();
        break;
      }
      default:
        break; // connected / mark / unknown — no-op
    }
  }

  // Outbound audio (μ-law 8kHz) → the Twilio media frame the shell sends
  // back over the same WS. Requires the streamSid from `start`.
  outboundMediaFrame(chunk: Buffer): string | null {
    if (!this.start?.streamSid) return null;
    return JSON.stringify({
      event: "media",
      streamSid: this.start.streamSid,
      media: { payload: chunk.toString("base64") },
    });
  }

  // Clear Twilio's outbound audio buffer (barge-in: caller starts talking
  // while TTS is playing).
  clearFrame(): string | null {
    if (!this.start?.streamSid) return null;
    return JSON.stringify({ event: "clear", streamSid: this.start.streamSid });
  }
}
