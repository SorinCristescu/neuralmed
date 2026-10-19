import "server-only";

import { canManage, isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import {
  AGENT_PLATFORMS,
  verifiedRelease,
  type AgentPlatform,
  type ReleaseEntry,
} from "@/lib/agent/release";
import { AGENT_RELEASES_BUCKET, storageAdmin } from "@/lib/storage/client";

// Agent releases, App side (docs/cnas-agent-protocol.md §9.4). The manifest is
// read from private storage on each call (rare: an admin download or an
// agent's 6-hourly check) and offered only if its signature verifies.

const URL_TTL_SECONDS = 10 * 60;

async function readManifest(): Promise<unknown> {
  try {
    const { data, error } = await storageAdmin.storage.from(AGENT_RELEASES_BUCKET).download("latest.json");
    if (error || !data) return null;
    return JSON.parse(await data.text());
  } catch (err) {
    console.error("[agent-releases] manifest unreadable:", err instanceof Error ? err.message : err);
    return null;
  }
}

async function signedUrl(path: string, downloadName?: string): Promise<string | null> {
  const { data, error } = await storageAdmin.storage
    .from(AGENT_RELEASES_BUCKET)
    .createSignedUrl(path, URL_TTL_SECONDS, downloadName ? { download: downloadName } : undefined);
  return error || !data ? null : data.signedUrl;
}

export function isAgentPlatform(value: string | null): value is AgentPlatform {
  return AGENT_PLATFORMS.includes(value as AgentPlatform);
}

/** §9.4: what an agent on `platform` should update to, or null. */
export async function latestUpdateFor(
  platform: AgentPlatform,
): Promise<{ version: string; sha256: string; signature: string; url: string } | null> {
  const release = verifiedRelease(await readManifest(), platform);
  if (!release) return null;
  const url = await signedUrl(release.entry.binary);
  if (!url) return null;
  return {
    version: release.version,
    sha256: release.entry.sha256,
    signature: release.entry.signature,
    url,
  };
}

export type AgentDownload = { platform: AgentPlatform; version: string; url: string; fileName: string };

/** Installer links for Setări → Calculatoare and Profil. Admin or physician. */
export async function agentDownloadsForContext(ctx: PracticeContext): Promise<AgentDownload[] | null> {
  if (!canManage(ctx) && !isPhysician(ctx)) return null;
  const manifest = await readManifest();
  const out: AgentDownload[] = [];
  for (const platform of AGENT_PLATFORMS) {
    const release = verifiedRelease(manifest, platform);
    if (!release) continue;
    const entry: ReleaseEntry = release.entry;
    const fileName = entry.installer.split("/").pop() ?? entry.installer;
    const url = await signedUrl(entry.installer, fileName);
    if (url) out.push({ platform, version: release.version, url, fileName });
  }
  return out;
}
