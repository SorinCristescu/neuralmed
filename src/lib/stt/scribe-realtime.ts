import WebSocket from "ws";

import { loggingEnabled } from "@/lib/messaging/zrm";

// ElevenLabs Scribe v2 Realtime streaming STT for the voice channel
// (replaces the Deepgram Flux arm). The relay feeds Twilio's μ-law 8kHz
// audio in; committed transcripts come back as turn events that drive
// agent turns.
//
// Two protocol differences from the Deepgram arm this replaced, both of
// which the relay depends on:
//   * audio goes up as BASE64 inside a JSON envelope, not as raw binary
//     frames — Twilio's payload is already base64, but StreamSession hands
//     us decoded Buffers, so we re-encode here.
//   * turn boundaries come from ElevenLabs' own VAD (commit_strategy=vad):
//     a *committed* transcript IS the end of an utterance. There is no
//     separate EndOfTurn event.
//
// Like the parser it replaces, parseSttMessage is deliberately tolerant of
// message-shape variation (snake_case `message_type` vs PascalCase `type`)
// and ignores anything unknown — a versioned protocol must not kill a live
// call.

const DEFAULT_STT_URL = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
const DEFAULT_MODEL = "scribe_v2_realtime";
const SAMPLE_RATE = 8000;

export type SttEvent =
  | { kind: "turn"; transcript: string } // utterance committed → run an agent turn
  | { kind: "partial"; transcript: string }
  | { kind: "ignore" };

function messageKind(msg: Record<string, unknown>): string {
  const raw = msg.message_type ?? msg.type;
  return typeof raw === "string" ? raw.toLowerCase().replace(/_/g, "") : "";
}

// Pure message parser — tolerant of shape variation; anything unknown is
// ignored.
export function parseSttMessage(raw: string): SttEvent {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { kind: "ignore" };
  }

  const kind = messageKind(msg);
  const transcript = typeof msg.text === "string" ? msg.text.trim() : "";
  if (!transcript) return { kind: "ignore" };

  // committed_transcript / final_transcript (+ the *WithTimestamps
  // variants) all mean "this utterance is settled" under commit_strategy=vad.
  if (kind.startsWith("committedtranscript") || kind.startsWith("finaltranscript")) {
    // Entity payloads reuse the committed prefix but carry no usable text
    // for us; they were filtered out above by the empty-text guard.
    return { kind: "turn", transcript };
  }
  if (kind.startsWith("partialtranscript")) {
    return { kind: "partial", transcript };
  }

  return { kind: "ignore" };
}

export function scribeRealtimeUrl(): string {
  const base = process.env.ELEVENLABS_STT_URL ?? DEFAULT_STT_URL;
  const params = new URLSearchParams({
    model_id: process.env.ELEVENLABS_STT_MODEL ?? DEFAULT_MODEL,
    language_code: process.env.ELEVENLABS_STT_LANGUAGE ?? "ro",
    // Twilio Media Streams are μ-law 8kHz; Scribe takes that natively, so
    // no transcoding hop in the call path.
    audio_format: "ulaw_8000",
    // Let ElevenLabs' VAD decide utterance boundaries — that is what makes
    // a committed transcript equivalent to the old EndOfTurn event.
    commit_strategy: "vad",
    // Zero Retention Mode is REQUESTED per call, not merely enabled on the
    // account (Invariant #6). Caller audio is PHI.
    enable_logging: String(loggingEnabled()),
  });
  return `${base}?${params}`;
}

export type ScribeHooks = {
  onTurn: (transcript: string) => void;
  onPartial?: (transcript: string) => void;
  onError?: (err: Error) => void;
};

type WsLike = Pick<WebSocket, "on" | "send" | "close" | "readyState">;
type WsFactory = (url: string, headers: Record<string, string>) => WsLike;

const defaultFactory: WsFactory = (url, headers) => new WebSocket(url, { headers });

// A live STT stream for one call. Injectable WS factory keeps the protocol
// logic testable without ElevenLabs.
export class ScribeStream {
  private ws: WsLike;

  constructor(hooks: ScribeHooks, factory: WsFactory = defaultFactory) {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
    this.ws = factory(scribeRealtimeUrl(), { "xi-api-key": key });
    this.ws.on("message", (data: unknown) => {
      const event = parseSttMessage(String(data));
      if (event.kind === "turn") hooks.onTurn(event.transcript);
      else if (event.kind === "partial") hooks.onPartial?.(event.transcript);
    });
    this.ws.on("error", (err: Error) => hooks.onError?.(err));
  }

  send(audio: Buffer): void {
    if (this.ws.readyState !== 1 /* OPEN */) return;
    this.ws.send(
      JSON.stringify({
        message_type: "input_audio_chunk",
        audio_base_64: audio.toString("base64"),
        // VAD owns commit decisions; never force one per chunk or every
        // 20ms frame would be its own "utterance".
        commit: false,
        sample_rate: SAMPLE_RATE,
      }),
    );
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // already closing — fine
    }
  }
}
