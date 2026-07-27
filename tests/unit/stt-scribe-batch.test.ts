import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  metadataFromPayload,
  transcriptFromPayload,
  verifyWebhookSignature,
} from "@/lib/stt/scribe-batch";

// Webhook authentication and payload parsing — the parts a spoofed or
// malformed callback would attack. Unlike the Deepgram arm this replaced,
// ElevenLabs signs the BODY, so a forged transcript is rejected outright
// rather than merely being raced by the legitimate one.

const SECRET = "whsec_test_secret";
const NOW = 1_800_000_000;

const META = {
  visitId: "0b0e8e46-1111-4222-8333-444455556666",
  practiceId: "1c1e8e46-1111-4222-8333-444455556666",
  physicianId: "2d2e8e46-1111-4222-8333-444455556666",
  chunkIndex: 3,
  totalChunks: 7,
};

function sign(body: string, timestamp = NOW, tag = "v0"): string {
  const mac = createHmac("sha256", SECRET)
    .update(`${timestamp}.${body}`)
    .digest("hex");
  return `t=${timestamp},${tag}=${mac}`;
}

describe("verifyWebhookSignature", () => {
  beforeEach(() => vi.stubEnv("ELEVENLABS_STT_WEBHOOK_SECRET", SECRET));
  afterEach(() => vi.unstubAllEnvs());

  it("accepts a correctly signed body", () => {
    const body = JSON.stringify({ text: "salut" });
    expect(verifyWebhookSignature(body, sign(body), SECRET, NOW)).toBe(true);
  });

  it("rejects a tampered body — the transcript itself is signed", () => {
    const body = JSON.stringify({ text: "salut" });
    const header = sign(body);
    const forged = JSON.stringify({ text: "fabricated clinical text" });
    expect(verifyWebhookSignature(forged, header, SECRET, NOW)).toBe(false);
  });

  it("accepts both v0 and v1 signature tags", () => {
    const body = JSON.stringify({ text: "ok" });
    expect(verifyWebhookSignature(body, sign(body, NOW, "v0"), SECRET, NOW)).toBe(
      true,
    );
    expect(verifyWebhookSignature(body, sign(body, NOW, "v1"), SECRET, NOW)).toBe(
      true,
    );
  });

  it("rejects stale timestamps (replay) and future skew", () => {
    const body = JSON.stringify({ text: "ok" });
    const old = sign(body, NOW - 3600);
    expect(verifyWebhookSignature(body, old, SECRET, NOW)).toBe(false);
    const future = sign(body, NOW + 3600);
    expect(verifyWebhookSignature(body, future, SECRET, NOW)).toBe(false);
  });

  it("fails closed without a secret or header", () => {
    const body = JSON.stringify({ text: "ok" });
    // No secret configured at all — an unverifiable callback is never trusted.
    vi.stubEnv("ELEVENLABS_STT_WEBHOOK_SECRET", "");
    expect(verifyWebhookSignature(body, sign(body), undefined, NOW)).toBe(false);
    expect(verifyWebhookSignature(body, null, SECRET, NOW)).toBe(false);
    expect(verifyWebhookSignature(body, "garbage", SECRET, NOW)).toBe(false);
  });
});

describe("transcriptFromPayload", () => {
  it("reads the flat (sync) and nested (webhook) shapes", () => {
    expect(transcriptFromPayload({ text: "bună ziua" })).toBe("bună ziua");
    expect(transcriptFromPayload({ data: { text: "bună ziua" } })).toBe(
      "bună ziua",
    );
  });

  it("returns null for error payloads and junk", () => {
    expect(transcriptFromPayload({ error: "failed" })).toBeNull();
    expect(transcriptFromPayload(null)).toBeNull();
    expect(transcriptFromPayload("nope")).toBeNull();
  });
});

describe("metadataFromPayload", () => {
  it("round-trips job identity from an object or a JSON string", () => {
    expect(metadataFromPayload({ webhook_metadata: META })).toEqual(META);
    expect(
      metadataFromPayload({ data: { webhook_metadata: JSON.stringify(META) } }),
    ).toEqual(META);
  });

  it("rejects partial or wrongly typed metadata", () => {
    expect(metadataFromPayload({ webhook_metadata: {} })).toBeNull();
    expect(
      metadataFromPayload({
        webhook_metadata: { ...META, chunkIndex: "3" },
      }),
    ).toBeNull();
    expect(metadataFromPayload({})).toBeNull();
  });
});
