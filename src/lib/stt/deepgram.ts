import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

// Deepgram batch STT (TASK-035, FR-008). One async request per audio chunk
// (chunks are self-contained files by design — TASK-034); Deepgram calls
// back per chunk and the webhook reassembles the transcript in index order.
//
// EU processing + retention: set DEEPGRAM_API_URL to Deepgram's EU endpoint
// and disable data retention in the Deepgram project settings (console →
// project → Data & Privacy → opt out of model improvement / set retention
// to zero). Both are account-level switches — they cannot be enforced from
// code, so they are part of the deploy checklist (see roadmap TASK-035).
//
// Custom vocabulary: nova-3 keyterms are English-only as of now, and the
// TASK-029 benchmark (which decides the vocabulary strategy for Romanian)
// is still blocked on a consented audio sample — wired in when the
// benchmark lands. scripts/stt-vocab-cardiology-ro.txt is ready for it.

const DEFAULT_API_URL = "https://api.deepgram.com";

export type DeepgramChunkJob = {
  visitId: string;
  practiceId: string;
  physicianId: string;
  chunkIndex: number;
  totalChunks: number;
  /** Short-lived signed URL Deepgram fetches the audio from. */
  audioUrl: string;
};

function apiKey(): string {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error("DEEPGRAM_API_KEY is not set");
  return key;
}

// ---------------------------------------------------------------------------
// callback authentication — Deepgram does not sign callbacks, so the
// callback URL itself carries an HMAC over the job identity + an expiry,
// keyed with the API key (already a shared secret between us and Deepgram's
// caller). The webhook recomputes and compares before touching tier2.
//
// LIMITS, by construction: the transcript BODY cannot be signed (Deepgram
// produces it after we sign), so within the validity window someone holding
// a leaked callback URL could POST fabricated text. Two mitigations bound
// this: the URL expires (CALLBACK_TTL), and the webhook is first-writer-
// wins per chunk + finalize-once — after the real callbacks land, replays
// and forgeries are no-ops. Residual: winning the race against Deepgram
// itself, which requires the URL from Deepgram's own logs mid-flight.
// ---------------------------------------------------------------------------

const CALLBACK_TTL_SECONDS = 24 * 3600;

export type CallbackIdentity = {
  visitId: string;
  practiceId: string;
  physicianId: string;
  chunkIndex: number;
  totalChunks: number;
  /** Unix seconds after which the signature is dead. */
  expiresAt: number;
};

export function callbackSignature(params: CallbackIdentity): string {
  return createHmac("sha256", apiKey())
    .update(
      [
        params.visitId,
        params.practiceId,
        params.physicianId,
        params.chunkIndex,
        params.totalChunks,
        params.expiresAt,
      ].join(":"),
    )
    .digest("hex");
}

export function verifyCallbackSignature(
  params: CallbackIdentity,
  signature: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (params.expiresAt < nowSeconds) return false;
  const expected = callbackSignature(params);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function buildCallbackUrl(job: DeepgramChunkJob): string {
  const base = process.env.APP_URL;
  if (!base) {
    throw new Error(
      "APP_URL is not set — Deepgram callbacks need the app's public URL",
    );
  }
  const expiresAt = Math.floor(Date.now() / 1000) + CALLBACK_TTL_SECONDS;
  const identity: CallbackIdentity = {
    visitId: job.visitId,
    practiceId: job.practiceId,
    physicianId: job.physicianId,
    chunkIndex: job.chunkIndex,
    totalChunks: job.totalChunks,
    expiresAt,
  };
  const url = new URL("/api/webhooks/deepgram", base);
  url.searchParams.set("visitId", job.visitId);
  url.searchParams.set("practiceId", job.practiceId);
  url.searchParams.set("physicianId", job.physicianId);
  url.searchParams.set("chunk", String(job.chunkIndex));
  url.searchParams.set("of", String(job.totalChunks));
  url.searchParams.set("exp", String(expiresAt));
  url.searchParams.set("sig", callbackSignature(identity));
  return url.toString();
}

// ---------------------------------------------------------------------------
// batch request
// ---------------------------------------------------------------------------

export async function requestChunkTranscription(
  job: DeepgramChunkJob,
): Promise<{ requestId: string }> {
  const listen = new URL(
    "/v1/listen",
    process.env.DEEPGRAM_API_URL ?? DEFAULT_API_URL,
  );
  listen.searchParams.set("model", "nova-3");
  listen.searchParams.set("language", "ro");
  listen.searchParams.set("smart_format", "true");
  listen.searchParams.set("punctuate", "true");
  listen.searchParams.set("callback", buildCallbackUrl(job));

  const res = await fetch(listen, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ url: job.audioUrl }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`deepgram listen ${res.status}: ${body.slice(0, 300)}`);
  }
  const payload = (await res.json()) as { request_id?: string };
  return { requestId: payload.request_id ?? "unknown" };
}

/** The transcript text out of a Deepgram batch-result payload. */
export function transcriptFromCallback(payload: unknown): string | null {
  const text = (
    payload as {
      results?: {
        channels?: { alternatives?: { transcript?: unknown }[] }[];
      };
    }
  )?.results?.channels?.[0]?.alternatives?.[0]?.transcript;
  return typeof text === "string" ? text : null;
}

// One-shot synchronous transcription (TASK-104, assistant push-to-talk): a
// short voice query goes to Deepgram's prerecorded endpoint and the JSON
// comes back in the same request — turn-based, no callback, no WS. Language
// defaults to Romanian; injectable fetch for tests.
export async function transcribeOnce(
  audio: ArrayBuffer | Buffer,
  mimeType: string,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  const params = new URLSearchParams({
    model: process.env.DEEPGRAM_PTT_MODEL ?? "nova-3",
    language: process.env.DEEPGRAM_PTT_LANGUAGE ?? "ro",
    smart_format: "true",
  });
  const base = process.env.DEEPGRAM_API_URL ?? DEFAULT_API_URL;
  const res = await fetchFn(`${base}/v1/listen?${params}`, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey()}`,
      "Content-Type": mimeType,
    },
    body: new Uint8Array(audio instanceof Buffer ? audio : new Uint8Array(audio)),
  });
  if (!res.ok) {
    // Status only — never echo the body.
    throw new Error(`[stt] transcription failed: HTTP ${res.status}`);
  }
  return transcriptFromCallback(await res.json());
}
