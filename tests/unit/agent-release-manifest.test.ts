import { generateKeyPairSync, sign } from "node:crypto";

import { describe, expect, it } from "vitest";

import { releaseMessage, verifiedRelease } from "@/lib/agent/release";

// docs/cnas-agent-protocol.md §9.3 — the App only offers a release whose
// signature verifies against the release key, same rule as the agent.

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("base64");
const sha = "a".repeat(64);

function signed(platform: string, version: string, digest = sha) {
  return sign(null, Buffer.from(releaseMessage(platform, version, digest)), privateKey).toString("base64");
}

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    version: "0.2.0",
    publishedAt: "2026-10-19T12:00:00Z",
    platforms: {
      "darwin-universal": {
        installer: "0.2.0/NeuralMed-Agent-0.2.0.pkg",
        binary: "0.2.0/cnas-agent-darwin-universal",
        sha256: sha,
        signature: signed("darwin-universal", "0.2.0"),
        ...overrides,
      },
    },
  };
}

describe("agent release manifest", () => {
  it("uses the exact protocol string", () => {
    expect(releaseMessage("windows-amd64", "1.2.3", sha)).toBe(
      `nm-agent-release\nwindows-amd64\n1.2.3\n${sha}`,
    );
  });

  it("accepts a correctly signed release", () => {
    expect(verifiedRelease(manifest(), "darwin-universal", pub)?.version).toBe("0.2.0");
  });

  it("refuses a missing platform, a bad signature and a signature for another platform", () => {
    expect(verifiedRelease(manifest(), "windows-amd64", pub)).toBeNull();
    expect(verifiedRelease(manifest({ sha256: "b".repeat(64) }), "darwin-universal", pub)).toBeNull();
    expect(
      verifiedRelease(manifest({ signature: signed("windows-amd64", "0.2.0") }), "darwin-universal", pub),
    ).toBeNull();
  });

  it("refuses paths outside the version folder", () => {
    expect(
      verifiedRelease(manifest({ binary: "0.1.0/cnas-agent-darwin-universal" }), "darwin-universal", pub),
    ).toBeNull();
    expect(
      verifiedRelease(manifest({ installer: "0.2.0/../x.pkg" }), "darwin-universal", pub),
    ).toBeNull();
  });

  it("refuses garbage and the wrong key", () => {
    expect(verifiedRelease(null, "darwin-universal", pub)).toBeNull();
    expect(verifiedRelease({ version: "latest" }, "darwin-universal", pub)).toBeNull();
    expect(verifiedRelease(manifest(), "darwin-universal")).toBeNull(); // real key, test signature
  });
});
