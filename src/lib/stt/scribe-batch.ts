import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { loggingEnabled } from "@/lib/messaging/zrm";

// ElevenLabs Scribe batch STT (replaces the Deepgram batch arm). One async
// request per audio chunk (chunks are self-contained files by design —
// TASK-034); ElevenLabs calls back per chunk and the webhook reassembles the
// transcript in index order.
//
// SECURITY NOTE — this is strictly stronger than the Deepgram arm it
// replaces. Deepgram did not sign callbacks, so that code signed the callback
// *URL* and documented the residual hole: the transcript BODY could not be
// signed, so a leaked URL could POST fabricated clinical text inside the
// validity window. ElevenLabs signs the request body (HMAC-SHA256 over
// `<timestamp>.<raw body>`), so forged transcripts are rejected outright and
// job identity travels in signed `webhook_metadata` rather than in query
// params.
//
// Retention: ZRM is requested PER REQUEST via enable_logging=false (see
// @/lib/messaging/zrm), gated on the operator's ELEVENLABS_ZRM_CONFIRMED
// attestation. Account eligibility for ZRM is Enterprise-only and cannot be
// verified from code, so it stays on the deploy checklist.

const DEFAULT_API_URL = "https://api.elevenlabs.io";
const DEFAULT_MODEL = "scribe_v2";

export type ScribeChunkJob = {
  visitId: string;
  practiceId: string;
  physicianId: string;
  chunkIndex: number;
  totalChunks: number;
  /** Short-lived signed URL ElevenLabs fetches the audio from. */
  audioUrl: string;
  /**
   * Domain terms to bias recognition. The live pipeline passes
   * CARDIOLOGY_KEYTERMS_RO (@/lib/stt/keyterms-ro); optional here so the
   * benchmark can run the with/without-keyterms comparison through the same
   * request path. Batch Scribe v2 caps this at 1000 terms x 50 chars.
   */
  keyterms?: string[];
};

/** Job identity we round-trip through ElevenLabs' signed webhook_metadata. */
export type ChunkMetadata = {
  visitId: string;
  practiceId: string;
  physicianId: string;
  chunkIndex: number;
  totalChunks: number;
};

function apiKey(): string {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
  return key;
}

function apiBase(): string {
  return process.env.ELEVENLABS_API_URL ?? DEFAULT_API_URL;
}

// ---------------------------------------------------------------------------
// webhook authentication
// ---------------------------------------------------------------------------

/** Max clock skew / delivery delay tolerated on a webhook, in seconds. */
const SIGNATURE_TOLERANCE_SECONDS = 30 * 60;

/**
 * Verify an `ElevenLabs-Signature: t=<unix>,v0=<hex>` header against the raw
 * body. Accepts both `v0` and `v1` signature tags — the published examples
 * differ on the version prefix and a mismatch there would fail closed on
 * every clinical transcript.
 */
export function verifyWebhookSignature(
  rawBody: string,
  header: string | null,
  secret: string | undefined = process.env.ELEVENLABS_STT_WEBHOOK_SECRET,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret || !header) return false;

  let timestamp: number | null = null;
  const provided: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=", 2);
    if (!value) continue;
    if (key === "t") timestamp = Number(value);
    else if (key === "v0" || key === "v1") provided.push(value);
  }
  if (timestamp === null || !Number.isFinite(timestamp) || provided.length === 0) {
    return false;
  }
  if (Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const a = Buffer.from(expected, "hex");
  return provided.some((sig) => {
    const b = Buffer.from(sig, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

// ---------------------------------------------------------------------------
// batch request
// ---------------------------------------------------------------------------

export async function requestChunkTranscription(
  job: ScribeChunkJob,
): Promise<{ requestId: string }> {
  const metadata: ChunkMetadata = {
    visitId: job.visitId,
    practiceId: job.practiceId,
    physicianId: job.physicianId,
    chunkIndex: job.chunkIndex,
    totalChunks: job.totalChunks,
  };

  const form = new FormData();
  form.set("model_id", process.env.ELEVENLABS_STT_BATCH_MODEL ?? DEFAULT_MODEL);
  form.set("source_url", job.audioUrl);
  form.set("language_code", process.env.ELEVENLABS_STT_LANGUAGE ?? "ro");
  form.set("webhook", "true");
  form.set("webhook_metadata", JSON.stringify(metadata));
  form.set("timestamps_granularity", "none");
  // Consultation audio is PHI — request zero retention explicitly.
  form.set("enable_logging", String(loggingEnabled()));
  form.set("diarize", "false");
  // One multipart field per term. A JSON-encoded array is read as a single
  // keyterm and rejected as longer than the 50-character limit.
  for (const term of job.keyterms ?? []) form.append("keyterms", term);

  const res = await fetch(`${apiBase()}/v1/speech-to-text`, {
    method: "POST",
    headers: { "xi-api-key": apiKey() },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`elevenlabs stt ${res.status}: ${body.slice(0, 300)}`);
  }
  const payload = (await res.json()) as { request_id?: string };
  return { requestId: payload.request_id ?? "unknown" };
}

/** The transcript text out of a Scribe result payload (sync or webhook). */
export function transcriptFromPayload(payload: unknown): string | null {
  const p = payload as {
    text?: unknown;
    transcript?: { text?: unknown };
    data?: { text?: unknown; transcription?: { text?: unknown } };
  };
  // The webhook (type "speech_to_text_transcription") nests the result at
  // data.transcription.text; the sync response is flat.
  const text =
    p?.text ?? p?.data?.transcription?.text ?? p?.data?.text ?? p?.transcript?.text;
  return typeof text === "string" ? text : null;
}

/** Job identity back out of a webhook payload. */
export function metadataFromPayload(payload: unknown): ChunkMetadata | null {
  const p = payload as {
    webhook_metadata?: unknown;
    data?: { webhook_metadata?: unknown };
  };
  let raw = p?.webhook_metadata ?? p?.data?.webhook_metadata;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  const m = raw as Partial<ChunkMetadata> | undefined;
  if (
    !m ||
    typeof m.visitId !== "string" ||
    typeof m.practiceId !== "string" ||
    typeof m.physicianId !== "string" ||
    typeof m.chunkIndex !== "number" ||
    typeof m.totalChunks !== "number"
  ) {
    return null;
  }
  return {
    visitId: m.visitId,
    practiceId: m.practiceId,
    physicianId: m.physicianId,
    chunkIndex: m.chunkIndex,
    totalChunks: m.totalChunks,
  };
}

// One-shot synchronous transcription (TASK-104, assistant push-to-talk): a
// short voice query goes to the prerecorded endpoint and the JSON comes back
// in the same request — turn-based, no callback, no WS. Language defaults to
// Romanian; injectable fetch for tests.
export async function transcribeOnce(
  audio: ArrayBuffer | Buffer,
  mimeType: string,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  const bytes = audio instanceof Buffer ? new Uint8Array(audio) : new Uint8Array(audio);
  const form = new FormData();
  form.set("model_id", process.env.ELEVENLABS_STT_BATCH_MODEL ?? DEFAULT_MODEL);
  form.set("language_code", process.env.ELEVENLABS_STT_LANGUAGE ?? "ro");
  form.set("enable_logging", String(loggingEnabled()));
  form.set("file", new Blob([bytes], { type: mimeType }), "audio");

  const res = await fetchFn(`${apiBase()}/v1/speech-to-text`, {
    method: "POST",
    headers: { "xi-api-key": apiKey() },
    body: form,
  });
  if (!res.ok) {
    // Status only — never echo the body.
    throw new Error(`[stt] transcription failed: HTTP ${res.status}`);
  }
  return transcriptFromPayload(await res.json());
}
