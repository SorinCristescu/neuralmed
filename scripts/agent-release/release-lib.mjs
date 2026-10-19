// Pure helpers for publishing a NeuralMed agent release
// (docs/cnas-agent-protocol.md §9.1–9.3). No I/O: hashing, Ed25519 signing
// and verification, artifact names and latest.json building/merging.
// The CLI around it is publish.mjs.

import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";

/** Release public key compiled into the agent (§9.3). */
export const RELEASE_PUBLIC_KEY = "bUiRc1qi6L1eM5tzv/IZ8ajyWuJ096NvSMWOTQw+OFM=";

/** Storage bucket (§9.2). */
export const RELEASE_BUCKET = "agent-releases";
export const MANIFEST_PATH = "latest.json";

// DER prefixes for raw 32-byte Ed25519 keys (RFC 8410).
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** @typedef {"darwin-universal" | "windows-amd64"} Platform */

/** File names per platform (§9.1). */
export const PLATFORMS = /** @type {const} */ ({
  "darwin-universal": {
    installer: (/** @type {string} */ v) => `NeuralMed-Agent-${v}.pkg`,
    binary: () => "cnas-agent-darwin-universal",
  },
  "windows-amd64": {
    installer: (/** @type {string} */ v) => `NeuralMed-Agent-${v}-setup.exe`,
    binary: () => "cnas-agent-windows-amd64.exe",
  },
});

/** @returns {Platform[]} */
export function platformIds() {
  return /** @type {Platform[]} */ (Object.keys(PLATFORMS));
}

const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Release versions are plain X.Y.Z (the App's manifest schema accepts nothing else). */
export function isReleaseVersion(/** @type {string} */ v) {
  return VERSION_RE.test(v);
}

/** semver order for X.Y.Z: negative, 0 or positive. */
export function compareVersions(/** @type {string} */ a, /** @type {string} */ b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/** `agent-v0.2.0` → `0.2.0`; a bare `0.2.0` is returned as is. */
export function versionFromRef(/** @type {string} */ ref) {
  const v = ref.replace(/^refs\/tags\//, "").replace(/^agent-v/, "");
  if (!isReleaseVersion(v)) throw new Error(`not a release version: '${ref}'`);
  return v;
}

/** Storage object paths for one platform of one version (§9.2). */
export function artifactPaths(/** @type {Platform} */ platform, /** @type {string} */ version) {
  const p = PLATFORMS[platform];
  if (!p) throw new Error(`unknown platform '${platform}'`);
  const installerFile = p.installer(version);
  const binaryFile = p.binary();
  return {
    installerFile,
    binaryFile,
    installer: `${version}/${installerFile}`,
    binary: `${version}/${binaryFile}`,
  };
}

export function sha256Hex(/** @type {Uint8Array} */ bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The exact signed string (§9.3). */
export function releaseMessage(
  /** @type {string} */ platform,
  /** @type {string} */ version,
  /** @type {string} */ sha256,
) {
  return `nm-agent-release\n${platform}\n${version}\n${sha256}`;
}

/**
 * Ed25519 private key from a base64 32-byte seed (AGENT_RELEASE_SIGNING_KEY).
 * @returns {import("node:crypto").KeyObject}
 */
export function privateKeyFromSeed(/** @type {string} */ seedB64) {
  const seed = Buffer.from((seedB64 ?? "").trim(), "base64");
  if (seed.length !== 32) {
    throw new Error(`release signing key must be a base64 32-byte seed (got ${seed.length} bytes)`);
  }
  return createPrivateKey({
    key: Buffer.concat([PKCS8_PREFIX, seed]),
    format: "der",
    type: "pkcs8",
  });
}

/** Raw 32-byte public key, base64, as compiled into the agent. */
export function publicKeyB64(/** @type {import("node:crypto").KeyObject} */ privateKey) {
  const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  return Buffer.from(spki).subarray(SPKI_PREFIX.length).toString("base64");
}

export function signRelease(
  /** @type {import("node:crypto").KeyObject} */ privateKey,
  /** @type {string} */ platform,
  /** @type {string} */ version,
  /** @type {string} */ sha256,
) {
  return sign(null, Buffer.from(releaseMessage(platform, version, sha256), "utf8"), privateKey).toString(
    "base64",
  );
}

export function verifyRelease(
  /** @type {string} */ publicKeyB64Raw,
  /** @type {string} */ platform,
  /** @type {string} */ version,
  /** @type {string} */ sha256,
  /** @type {string} */ signatureB64,
) {
  try {
    const raw = Buffer.from(publicKeyB64Raw, "base64");
    if (raw.length !== 32) return false;
    const key = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
    return verify(
      null,
      Buffer.from(releaseMessage(platform, version, sha256), "utf8"),
      key,
      Buffer.from(signatureB64, "base64"),
    );
  } catch {
    return false;
  }
}

/**
 * @typedef {{ installer: string, binary: string, sha256: string, signature: string }} PlatformEntry
 * @typedef {{ version: string, publishedAt: string, platforms: Record<string, PlatformEntry> }} Manifest
 */

/**
 * The latest.json entry for one platform. The signature is verified against
 * the key's own public half before it is returned.
 * @returns {PlatformEntry}
 */
export function buildEntry(
  /** @type {{ platform: Platform, version: string, binary: Uint8Array, privateKey: import("node:crypto").KeyObject }} */ {
    platform,
    version,
    binary,
    privateKey,
  },
) {
  if (!isReleaseVersion(version)) throw new Error(`version must be X.Y.Z, got '${version}'`);
  const { installer, binary: binaryPath } = artifactPaths(platform, version);
  const sha256 = sha256Hex(binary);
  const signature = signRelease(privateKey, platform, version, sha256);
  if (!verifyRelease(publicKeyB64(privateKey), platform, version, sha256, signature)) {
    throw new Error(`self-verification of the ${platform} signature failed`);
  }
  return { installer, binary: binaryPath, sha256, signature };
}

/**
 * Merges new platform entries into the current latest.json.
 * - no current manifest, or an older version: the new release replaces it;
 * - the same version: platforms are merged (new entries win);
 * - a newer version is already published: refused unless `force`.
 * @returns {Manifest}
 */
export function mergeManifest(
  /** @type {Manifest | null | undefined} */ current,
  /** @type {{ version: string, publishedAt: string, platforms: Record<string, PlatformEntry> }} */ next,
  /** @type {{ force?: boolean }} */ { force = false } = {},
) {
  if (!isReleaseVersion(next.version)) throw new Error(`version must be X.Y.Z, got '${next.version}'`);
  if (Object.keys(next.platforms).length === 0) throw new Error("no platforms to publish");
  const cur = current && isReleaseVersion(current.version) ? current : null;
  if (cur) {
    const order = compareVersions(next.version, cur.version);
    if (order < 0 && !force) {
      throw new Error(
        `latest.json already points at ${cur.version}; refusing to move it back to ${next.version} (use --force)`,
      );
    }
    if (order === 0) {
      return {
        version: next.version,
        publishedAt: next.publishedAt,
        platforms: { ...cur.platforms, ...next.platforms },
      };
    }
  }
  return { version: next.version, publishedAt: next.publishedAt, platforms: { ...next.platforms } };
}

/**
 * Every problem with a manifest: shape, paths outside the version folder,
 * signatures that do not verify. Empty array = valid.
 * @returns {string[]}
 */
export function manifestProblems(/** @type {Manifest} */ manifest, publicKey = RELEASE_PUBLIC_KEY) {
  const problems = [];
  if (!manifest || typeof manifest !== "object") return ["manifest is not an object"];
  const { version, publishedAt, platforms } = manifest;
  if (!isReleaseVersion(version)) problems.push(`bad version '${version}'`);
  if (typeof publishedAt !== "string" || Number.isNaN(Date.parse(publishedAt))) {
    problems.push(`bad publishedAt '${publishedAt}'`);
  }
  if (!platforms || typeof platforms !== "object" || Object.keys(platforms).length === 0) {
    problems.push("no platforms");
    return problems;
  }
  for (const [platform, e] of Object.entries(platforms)) {
    if (!(platform in PLATFORMS)) problems.push(`unknown platform '${platform}'`);
    if (!e || !/^[0-9a-f]{64}$/.test(e.sha256 ?? "")) {
      problems.push(`${platform}: bad sha256`);
      continue;
    }
    for (const key of /** @type {const} */ (["installer", "binary"])) {
      const p = e[key];
      if (typeof p !== "string" || !p.startsWith(`${version}/`) || p.includes("..")) {
        problems.push(`${platform}: ${key} '${p}' is outside ${version}/`);
      }
    }
    if (!verifyRelease(publicKey, platform, version, e.sha256, e.signature)) {
      problems.push(`${platform}: signature does not verify`);
    }
  }
  return problems;
}
