import "server-only";

import { auth } from "@clerk/nextjs/server";

import { getPracticeContext } from "@/lib/auth/context";
import { getPlatformContext } from "@/lib/auth/platform-context";

import { audiencesForMember, audiencesForPlatform, canRead, type DocAudience } from "./audience";
import { shownInDeployment } from "./deployment";
import { DOCS_BASE_URL, pageAudience } from "./source";

// Who is reading the docs, and what they may see. The practice docs read the
// member's capabilities; the platform copy (/platform/documentatie) is for
// platform staff, who see everything. Null: not signed in / not entitled.

export const PLATFORM_DOCS_BASE_URL = "/platform/documentatie";

export type DocsBase = typeof DOCS_BASE_URL | typeof PLATFORM_DOCS_BASE_URL;

export async function docsReader(base: DocsBase): Promise<Set<DocAudience> | null> {
  if (base === PLATFORM_DOCS_BASE_URL) {
    const platform = await getPlatformContext();
    return platform ? audiencesForPlatform() : null;
  }
  const { isAuthenticated, orgId } = await auth();
  // Demo: staff and prospects have a demo cabinet without an organization.
  if (!isAuthenticated || (!orgId && process.env.DEMO_MODE !== "1")) return null;
  const ctx = await getPracticeContext();
  return audiencesForMember(ctx);
}

export function readableUrl(reader: ReadonlySet<DocAudience>) {
  return (url: string) => shownInDeployment(url) && canRead(pageAudience(url), reader);
}

// The content is authored against /documentatie; the platform copy serves the
// same pages under its own prefix.
export function rebaseUrl(url: string, base: DocsBase): string {
  if (base === DOCS_BASE_URL || !url.startsWith(DOCS_BASE_URL)) return url;
  return base + url.slice(DOCS_BASE_URL.length);
}
