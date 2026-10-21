import "server-only";

import { clerkClient } from "@clerk/nextjs/server";

// Granting demo access, from the REAL app (docs/plans/cabinet-demo.md
// §Step 8). The demo deployment reads `publicMetadata.demoAccess` on the
// shared Clerk user to give staff and prospects a personal demo cabinet
// (see src/lib/demo/cabinet.ts). Members of a real organization need nothing:
// they open their organization's demo cabinet. Prospects get theirs through
// a 14-day access link (src/features/demo/server/access.ts).

// `phone` (E.164, prospects only) is the number from their demo request: the
// demo deployment routes calls to its shared reception number by the caller's
// phone (docs/plans/demo-receptie-vocala.md).
export type DemoAccessMetadata = {
  kind: "staff" | "prospect";
  expiresAt?: string;
  grantedAt: string;
  phone?: string;
};

/** The demo deployment's base URL, or null when not configured. */
export function demoAppUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_DEMO_APP_URL?.trim().replace(/\/+$/, "");
  return url && /^https?:\/\//.test(url) ? url : null;
}

/** Mark a platform staff member as having a personal demo cabinet. */
export async function grantStaffDemoAccess(userId: string): Promise<void> {
  const clerk = await clerkClient();
  const user = await clerk.users.getUser(userId);
  const current = (user.publicMetadata as { demoAccess?: DemoAccessMetadata }).demoAccess;
  if (current?.kind === "staff") return;
  await clerk.users.updateUserMetadata(userId, {
    publicMetadata: { demoAccess: { kind: "staff", grantedAt: new Date().toISOString() } },
  });
}

/** A prospect (demo-only user) must not use the real app. */
export function isDemoProspect(publicMetadata: unknown): boolean {
  const access = (publicMetadata as { demoAccess?: DemoAccessMetadata } | null)?.demoAccess;
  return access?.kind === "prospect";
}
