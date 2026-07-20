import WebSocket from "ws";

// Deepgram streaming STT for the voice channel (TASK-073, FR-020). The
// relay feeds Twilio's μ-law 8kHz audio in; utterance ends come back as
// turn events that drive agent turns.
//
// Endpoint/model come from env: DEEPGRAM_FLUX_URL defaults to Deepgram's
// Flux v2 listen endpoint; if Romanian coverage on Flux lags, point it at
// the classic /v1/listen streaming endpoint instead — parseSttMessage
// understands BOTH message shapes (Flux TurnInfo events and classic
// Results with speech_final), so the swap is config, not code.

const DEFAULT_FLUX_URL = "wss://api.deepgram.com/v2/listen";

export type SttEvent =
  | { kind: "turn"; transcript: string } // utterance end → run an agent turn
  | { kind: "partial"; transcript: string }
  | { kind: "ignore" };

// Pure message parser — tolerant of both Deepgram shapes; anything unknown
// is ignored (a versioned protocol must not kill the call).
export function parseSttMessage(raw: string): SttEvent {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { kind: "ignore" };
  }

  // Flux v2: {type:"TurnInfo", event:"EndOfTurn"|"Update", transcript:"..."}
  if (msg.type === "TurnInfo") {
    const transcript = typeof msg.transcript === "string" ? msg.transcript.trim() : "";
    if (!transcript) return { kind: "ignore" };
    return msg.event === "EndOfTurn"
      ? { kind: "turn", transcript }
      : { kind: "partial", transcript };
  }

  // Classic streaming: {type:"Results", is_final, speech_final,
  //   channel:{alternatives:[{transcript}]}}
  if (msg.type === "Results") {
    const channel = msg.channel as
      | { alternatives?: { transcript?: string }[] }
      | undefined;
    const transcript = channel?.alternatives?.[0]?.transcript?.trim() ?? "";
    if (!transcript) return { kind: "ignore" };
    return msg.speech_final === true
      ? { kind: "turn", transcript }
      : { kind: "partial", transcript };
  }

  return { kind: "ignore" };
}

export function fluxUrl(): string {
  const base = process.env.DEEPGRAM_FLUX_URL ?? DEFAULT_FLUX_URL;
  const params = new URLSearchParams({
    model: process.env.DEEPGRAM_FLUX_MODEL ?? "flux-general",
    language: process.env.DEEPGRAM_FLUX_LANGUAGE ?? "ro",
    encoding: "mulaw",
    sample_rate: "8000",
  });
  return `${base}?${params}`;
}

export type FluxHooks = {
  onTurn: (transcript: string) => void;
  onPartial?: (transcript: string) => void;
  onError?: (err: Error) => void;
};

type WsLike = Pick<WebSocket, "on" | "send" | "close" | "readyState">;
type WsFactory = (url: string, headers: Record<string, string>) => WsLike;

const defaultFactory: WsFactory = (url, headers) => new WebSocket(url, { headers });

// A live STT stream for one call. Injectable WS factory keeps the protocol
// logic testable without Deepgram.
export class FluxStream {
  private ws: WsLike;

  constructor(hooks: FluxHooks, factory: WsFactory = defaultFactory) {
    const key = process.env.DEEPGRAM_API_KEY;
    if (!key) throw new Error("DEEPGRAM_API_KEY is not set");
    this.ws = factory(fluxUrl(), { Authorization: `Token ${key}` });
    this.ws.on("message", (data: unknown) => {
      const event = parseSttMessage(String(data));
      if (event.kind === "turn") hooks.onTurn(event.transcript);
      else if (event.kind === "partial") hooks.onPartial?.(event.transcript);
    });
    this.ws.on("error", (err: Error) => hooks.onError?.(err));
  }

  send(audio: Buffer): void {
    if (this.ws.readyState === 1 /* OPEN */) this.ws.send(audio);
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // already closing — fine
    }
  }
}
