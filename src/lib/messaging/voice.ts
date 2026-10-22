import { timingSafeEqual } from "node:crypto";

// Voice-call TwiML + stream plumbing (TASK-072, FR-020).
//
// ARCHITECTURE CHOICE (the roadmap asks this to be documented): Twilio Media
// Streams needs a LONG-LIVED bidirectional WebSocket, which Next.js
// serverless route handlers cannot host. We use a SEPARATE lightweight WS
// relay service (services/voice-relay, plain Node `ws`) deployed on an
// always-on host (Railway/Fly/VM). The Next webhook stays the front door —
// it authenticates Twilio (signature), resolves the practice, and answers
// with TwiML that connects the call's audio to the relay:
//
//   Twilio call ──POST /api/webhooks/twilio/voice──▶ Next (auth + TwiML)
//        │                                              │
//        └───────WSS media stream──▶ voice-relay ◀──────┘ (VOICE_STREAM_URL)
//                                        │
//                          Flux STT ⇄ agent ⇄ ElevenLabs TTS  (TASK-073/074)
//
// The relay learns WHICH practice/call it serves from <Parameter> values on
// the <Stream> — Twilio forwards them in the WS "start" frame — so the
// relay itself holds no routing table. VOICE_STREAM_URL unset → the webhook
// answers with a polite RO "call back / use WhatsApp" message instead of
// failing the call.

export const escapeXml = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// The relay's WS endpoint is a PUBLIC hostname (a tunnel in dev, a host in
// prod) and Twilio cannot set headers on a Media Stream, so the only place a
// credential fits is the URL — and only its PATH: <Stream url> does not
// support query strings (Twilio drops them; a ?k= secret never reached the
// relay and live calls failed with error 31920). VOICE_STREAM_SECRET is
// appended as the last path segment here and checked by the relay on
// upgrade (authorizeStreamRequest) — one env var, one source of truth.
export function voiceStreamUrl(): string | null {
  const base = process.env.VOICE_STREAM_URL;
  if (!base) return null;
  const secret = process.env.VOICE_STREAM_SECRET;
  if (!secret) return base;
  return `${base.replace(/\/+$/, "")}/${encodeURIComponent(secret)}`;
}

// Relay side of the same contract: is the upgrade request for
// /stream/<secret>? FAILS CLOSED — an unset secret refuses every connection
// rather than leaving the relay open to anyone who finds the hostname (the
// same rule /api/voice/turn applies to VOICE_RELAY_SECRET).
export function authorizeStreamRequest(requestUrl: string | undefined): boolean {
  const secret = process.env.VOICE_STREAM_SECRET;
  if (!secret) return false;
  if (!requestUrl) return false;
  // `ws` gives a path-only URL; the base is irrelevant, only the path is read.
  let provided: string;
  try {
    const match = /^\/stream\/([^/]+)$/.exec(new URL(requestUrl, "http://relay.invalid").pathname);
    if (!match) return false;
    provided = decodeURIComponent(match[1]);
  } catch {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  // timingSafeEqual throws on length mismatch; compare lengths first.
  return a.length === b.length && timingSafeEqual(a, b);
}

// TwiML that opens the bidirectional media stream to the relay. The
// custom parameters ride into the relay's "start" frame.
export function connectStreamTwiml(input: {
  streamUrl: string;
  practiceId: string;
  callSid: string;
  callerPhone: string;
  /** Back from a transfer nobody answered: no new greeting (voiceAgent). */
  resume?: boolean;
}): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
    `<Connect><Stream url="${escapeXml(input.streamUrl)}">` +
    `<Parameter name="practiceId" value="${escapeXml(input.practiceId)}"/>` +
    `<Parameter name="callSid" value="${escapeXml(input.callSid)}"/>` +
    `<Parameter name="callerPhone" value="${escapeXml(input.callerPhone)}"/>` +
    (input.resume ? `<Parameter name="resume" value="1"/>` : "") +
    `</Stream></Connect></Response>`
  );
}

// Fallback when the relay is not configured/reachable: a fixed RO message
// (Twilio's built-in TTS) pointing the caller at WhatsApp — the call is
// never dropped silently. Alice reads ro-RO.
export const VOICE_UNAVAILABLE_RO =
  "Bună ziua. Asistentul vocal nu este disponibil momentan. " +
  "Vă rugăm să reveniți sau să ne scrieți pe WhatsApp. Mulțumim.";

// Demo deployment: the caller's phone is not tied to any open demo cabinet
// (unknown, hidden, or the access ended). Say how to fix it and hang up —
// never route the call into someone else's cabinet.
export const DEMO_UNKNOWN_CALLER_RO =
  "Bună ziua. Acest număr este pentru demonstrația NeuralMed. " +
  "Nu am găsit un cabinet demo pentru numărul de pe care sunați. " +
  "Adăugați numărul dumneavoastră în cabinetul demo, la Recepție, apoi sunați din nou. Mulțumim.";

export function sayDemoUnknownCallerTwiml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
    `<Say language="ro-RO">${escapeXml(DEMO_UNKNOWN_CALLER_RO)}</Say>` +
    `<Hangup/></Response>`
  );
}

export function sayUnavailableTwiml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
    `<Say language="ro-RO">${escapeXml(VOICE_UNAVAILABLE_RO)}</Say>` +
    `<Hangup/></Response>`
  );
}

// Platform switch «Voce» off (0103): the call is refused before it is
// answered. Twilio bills nothing for a rejected inbound call; the caller
// hears the line busy, as if nobody had picked up.
export function rejectCallTwiml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="busy"/></Response>`;
}
