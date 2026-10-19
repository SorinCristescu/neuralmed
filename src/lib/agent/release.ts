import { createPublicKey, verify } from "node:crypto";

import { z } from "zod";

// Agent releases (docs/cnas-agent-protocol.md §9). Pure: manifest shape, the
// signed string, and verification against the release public key.
//
// The agent verifies every update itself (§9.3) and trusts neither storage
// nor the App. The App verifies too, so a bad manifest is never even offered
// to an agent or to an admin downloading the installer.

export const RELEASE_PUBLIC_KEY = "bUiRc1qi6L1eM5tzv/IZ8ajyWuJ096NvSMWOTQw+OFM=";

export const AGENT_PLATFORMS = ["darwin-universal", "windows-amd64"] as const;
export type AgentPlatform = (typeof AGENT_PLATFORMS)[number];

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const platformEntry = z.object({
  installer: z.string().min(1).max(200),
  binary: z.string().min(1).max(200),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  signature: z.string().min(40).max(200),
});

export const manifestSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  publishedAt: z.string(),
  platforms: z.record(z.string(), platformEntry),
});

export type ReleaseManifest = z.infer<typeof manifestSchema>;
export type ReleaseEntry = z.infer<typeof platformEntry>;

export function releaseMessage(platform: string, version: string, sha256: string): string {
  return `nm-agent-release\n${platform}\n${version}\n${sha256}`;
}

export function verifyReleaseSignature(
  platform: string,
  version: string,
  sha256: string,
  signatureB64: string,
  publicKeyB64: string = RELEASE_PUBLIC_KEY,
): boolean {
  try {
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyB64, "base64")]),
      format: "der",
      type: "spki",
    });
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
 * The verified entry for one platform, or null when the manifest is missing,
 * malformed, has no build for that platform, or its signature doesn't verify.
 * Paths must stay inside the version's folder.
 */
export function verifiedRelease(
  raw: unknown,
  platform: AgentPlatform,
  publicKeyB64: string = RELEASE_PUBLIC_KEY,
): { version: string; entry: ReleaseEntry } | null {
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { version, platforms } = parsed.data;
  const entry = platforms[platform];
  if (!entry) return null;
  const inFolder = (p: string) => p.startsWith(`${version}/`) && !p.includes("..");
  if (!inFolder(entry.installer) || !inFolder(entry.binary)) return null;
  if (!verifyReleaseSignature(platform, version, entry.sha256, entry.signature, publicKeyB64)) {
    return null;
  }
  return { version, entry };
}
