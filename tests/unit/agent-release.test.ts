import { describe, expect, it } from "vitest";

import { verifiedRelease } from "@/lib/agent/release";

import {
  RELEASE_PUBLIC_KEY,
  artifactPaths,
  buildEntry,
  compareVersions,
  manifestProblems,
  mergeManifest,
  privateKeyFromSeed,
  publicKeyB64,
  releaseMessage,
  sha256Hex,
  signRelease,
  verifyRelease,
  versionFromRef,
} from "../../scripts/agent-release/release-lib.mjs";

// docs/cnas-agent-protocol.md §9.2–9.3 — the release script's signing and
// latest.json building. RFC 8032 §7.1 test 1 pins the seed → key derivation.
const RFC_SEED = Buffer.from(
  "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
  "hex",
).toString("base64");
const RFC_PUBLIC = Buffer.from(
  "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
  "hex",
).toString("base64");

const key = privateKeyFromSeed(RFC_SEED);
const pub = publicKeyB64(key);
const binary = Buffer.from("fake agent binary");

describe("agent release signing", () => {
  it("derives the Ed25519 key from a base64 32-byte seed (RFC 8032 vector)", () => {
    expect(pub).toBe(RFC_PUBLIC);
  });

  it("rejects a seed that is not 32 bytes", () => {
    expect(() => privateKeyFromSeed(Buffer.alloc(31).toString("base64"))).toThrow(/32-byte/);
    expect(() => privateKeyFromSeed("")).toThrow(/32-byte/);
  });

  it("signs the exact protocol string", () => {
    expect(releaseMessage("darwin-universal", "0.2.0", "ab")).toBe(
      "nm-agent-release\ndarwin-universal\n0.2.0\nab",
    );
    const sha = sha256Hex(binary);
    const sig = signRelease(key, "windows-amd64", "0.2.0", sha);
    expect(verifyRelease(pub, "windows-amd64", "0.2.0", sha, sig)).toBe(true);
    expect(verifyRelease(pub, "darwin-universal", "0.2.0", sha, sig)).toBe(false);
    expect(verifyRelease(pub, "windows-amd64", "0.2.1", sha, sig)).toBe(false);
    expect(verifyRelease(RELEASE_PUBLIC_KEY, "windows-amd64", "0.2.0", sha, sig)).toBe(false);
  });

  it("builds entries with §9.2 paths and the binary's sha256", () => {
    const e = buildEntry({ platform: "darwin-universal", version: "0.2.0", binary, privateKey: key });
    expect(e.installer).toBe("0.2.0/NeuralMed-Agent-0.2.0.pkg");
    expect(e.binary).toBe("0.2.0/cnas-agent-darwin-universal");
    expect(e.sha256).toBe(sha256Hex(binary));
    expect(artifactPaths("windows-amd64", "1.0.0")).toEqual({
      installerFile: "NeuralMed-Agent-1.0.0-setup.exe",
      binaryFile: "cnas-agent-windows-amd64.exe",
      installer: "1.0.0/NeuralMed-Agent-1.0.0-setup.exe",
      binary: "1.0.0/cnas-agent-windows-amd64.exe",
    });
  });

  it("produces a manifest the App accepts", () => {
    const manifest = mergeManifest(null, {
      version: "0.2.0",
      publishedAt: "2026-10-19T12:00:00Z",
      platforms: {
        "darwin-universal": buildEntry({ platform: "darwin-universal", version: "0.2.0", binary, privateKey: key }),
        "windows-amd64": buildEntry({ platform: "windows-amd64", version: "0.2.0", binary, privateKey: key }),
      },
    });
    expect(manifestProblems(manifest, pub)).toEqual([]);
    expect(verifiedRelease(manifest, "darwin-universal", pub)?.version).toBe("0.2.0");
    expect(verifiedRelease(manifest, "windows-amd64", pub)?.entry.sha256).toBe(sha256Hex(binary));
    // Not signed with the production key, so the real check refuses it.
    expect(verifiedRelease(manifest, "windows-amd64")).toBeNull();
  });
});

describe("latest.json merge", () => {
  const entry = (platform: "darwin-universal" | "windows-amd64", version: string) =>
    buildEntry({ platform, version, binary, privateKey: key });
  const at = "2026-10-19T12:00:00Z";

  it("merges platforms of the same version", () => {
    const cur = mergeManifest(null, { version: "0.2.0", publishedAt: at, platforms: { "darwin-universal": entry("darwin-universal", "0.2.0") } });
    const next = mergeManifest(cur, { version: "0.2.0", publishedAt: at, platforms: { "windows-amd64": entry("windows-amd64", "0.2.0") } });
    expect(Object.keys(next.platforms).sort()).toEqual(["darwin-universal", "windows-amd64"]);
    expect(manifestProblems(next, pub)).toEqual([]);
  });

  it("replaces an older version entirely", () => {
    const cur = mergeManifest(null, { version: "0.2.0", publishedAt: at, platforms: { "darwin-universal": entry("darwin-universal", "0.2.0") } });
    const next = mergeManifest(cur, { version: "0.10.0", publishedAt: at, platforms: { "windows-amd64": entry("windows-amd64", "0.10.0") } });
    expect(next.version).toBe("0.10.0");
    expect(Object.keys(next.platforms)).toEqual(["windows-amd64"]);
  });

  it("refuses to move latest.json back unless forced", () => {
    const cur = mergeManifest(null, { version: "0.3.0", publishedAt: at, platforms: { "darwin-universal": entry("darwin-universal", "0.3.0") } });
    const older = { version: "0.2.9", publishedAt: at, platforms: { "darwin-universal": entry("darwin-universal", "0.2.9") } };
    expect(() => mergeManifest(cur, older)).toThrow(/refusing/);
    expect(mergeManifest(cur, older, { force: true }).version).toBe("0.2.9");
  });

  it("flags tampered or misplaced entries", () => {
    const m = mergeManifest(null, { version: "0.2.0", publishedAt: at, platforms: { "darwin-universal": entry("darwin-universal", "0.2.0") } });
    const tampered = structuredClone(m);
    tampered.platforms["darwin-universal"].sha256 = "0".repeat(64);
    expect(manifestProblems(tampered, pub)).toContain("darwin-universal: signature does not verify");
    const moved = structuredClone(m);
    moved.platforms["darwin-universal"].binary = "0.1.0/cnas-agent-darwin-universal";
    expect(manifestProblems(moved, pub).join()).toMatch(/outside 0\.2\.0\//);
  });
});

describe("versions", () => {
  it("parses tags and orders numerically", () => {
    expect(versionFromRef("agent-v1.2.3")).toBe("1.2.3");
    expect(versionFromRef("refs/tags/agent-v0.2.0")).toBe("0.2.0");
    expect(() => versionFromRef("agent-v1.2")).toThrow();
    expect(() => versionFromRef("1.2.3-beta")).toThrow();
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });
});
