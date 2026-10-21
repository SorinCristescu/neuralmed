import "server-only";

import { auth } from "@clerk/nextjs/server";

import { getPracticeContext } from "@/lib/auth/context";
import { getPlatformContext } from "@/lib/auth/platform-context";

import { audiencesForMember, audiencesForPlatform, canRead, type DocAudience } from "./audience";
import { pageAudience } from "./source";

// Who is reading the docs, and what they may see. A cabinet member reads by
// their capabilities; platform staff support every cabinet, so they read
// everything, the platform section too (the platform has no docs page of its
// own — staff reach these from the app). Null: not signed in / no cabinet.
export async function docsReader(): Promise<Set<DocAudience> | null> {
  const { isAuthenticated, orgId } = await auth();
  if (!isAuthenticated || !orgId) return null;
  if (await getPlatformContext()) return audiencesForPlatform();
  const ctx = await getPracticeContext();
  return audiencesForMember(ctx);
}

export function readableUrl(reader: ReadonlySet<DocAudience>) {
  return (url: string) => canRead(pageAudience(url), reader);
}
