import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildCallbackUrl,
  callbackSignature,
  transcriptFromCallback,
  verifyCallbackSignature,
} from "@/lib/stt/deepgram";

// TASK-035: callback authentication and payload parsing — the parts a
// spoofed or malformed webhook call would attack. The live round-trip is
// dev/deploy verification (Deepgram must reach APP_URL).

const NOW = 1_800_000_000;
const JOB = {
  visitId: "0b0e8e46-1111-4222-8333-444455556666",
  practiceId: "1c1e8e46-1111-4222-8333-444455556666",
  physicianId: "2d2e8e46-1111-4222-8333-444455556666",
  chunkIndex: 3,
  totalChunks: 7,
  expiresAt: NOW + 3600,
};

describe("deepgram callback auth", () => {
  beforeEach(() => {
    vi.stubEnv("DEEPGRAM_API_KEY", "dg_test_key");
    vi.stubEnv("APP_URL", "https://app.neuralmed.ro");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("accepts its own signature and rejects tampering", () => {
    const sig = callbackSignature(JOB);
    expect(verifyCallbackSignature(JOB, sig, NOW)).toBe(true);
    // Any identity field change invalidates the signature.
    expect(
      verifyCallbackSignature({ ...JOB, chunkIndex: 4 }, sig, NOW),
    ).toBe(false);
    expect(
      verifyCallbackSignature(
        { ...JOB, physicianId: JOB.practiceId },
        sig,
        NOW,
      ),
    ).toBe(false);
    // Malformed hex of the wrong length must not throw.
    expect(verifyCallbackSignature(JOB, "abcd", NOW)).toBe(false);
  });

  it("expired signatures are dead, and expiry itself is signed", () => {
    const sig = callbackSignature(JOB);
    // Past the expiry — even a valid signature is refused.
    expect(verifyCallbackSignature(JOB, sig, JOB.expiresAt + 1)).toBe(false);
    // Extending the expiry without re-signing invalidates the HMAC.
    expect(
      verifyCallbackSignature(
        { ...JOB, expiresAt: JOB.expiresAt + 9999 },
        sig,
        NOW,
      ),
    ).toBe(false);
  });

  it("builds a callback URL carrying the full signed identity + expiry", () => {
    const url = new URL(buildCallbackUrl({ ...JOB, audioUrl: "unused" }));
    expect(url.origin).toBe("https://app.neuralmed.ro");
    expect(url.pathname).toBe("/api/webhooks/deepgram");
    expect(url.searchParams.get("visitId")).toBe(JOB.visitId);
    expect(url.searchParams.get("chunk")).toBe("3");
    expect(url.searchParams.get("of")).toBe("7");
    const exp = Number(url.searchParams.get("exp"));
    expect(exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(url.searchParams.get("sig")).toBe(
      callbackSignature({ ...JOB, expiresAt: exp }),
    );
  });
});

describe("transcriptFromCallback", () => {
  it("extracts the batch transcript text", () => {
    expect(
      transcriptFromCallback({
        results: {
          channels: [{ alternatives: [{ transcript: "text transcris" }] }],
        },
      }),
    ).toBe("text transcris");
  });

  it("returns null for error payloads and junk", () => {
    expect(transcriptFromCallback({ err_code: "x" })).toBeNull();
    expect(transcriptFromCallback(null)).toBeNull();
    expect(
      transcriptFromCallback({ results: { channels: [] } }),
    ).toBeNull();
    // A non-string transcript (defensive) is rejected, not coerced.
    expect(
      transcriptFromCallback({
        results: { channels: [{ alternatives: [{ transcript: 42 }] }] },
      }),
    ).toBeNull();
  });
});
