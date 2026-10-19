import "server-only";

import { clerkClient } from "@clerk/nextjs/server";

// Granting demo access, from the REAL app (docs/plans/cabinet-demo.md
// §Step 8). The demo deployment reads `publicMetadata.demoAccess` on the
// shared Clerk user to give staff and prospects a personal demo cabinet
// (see src/lib/demo/cabinet.ts). Members of a real organization need nothing:
// they open their organization's demo cabinet.

export type DemoAccessMetadata = { kind: "staff" | "prospect"; expiresAt?: string; grantedAt: string };

export const PROSPECT_DEMO_DAYS = 14;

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

/**
 * Give a prospect a temporary personal demo. An existing Clerk user gets the
 * metadata directly (share the demo link with them); a new address gets a
 * Clerk invitation e-mail whose sign-up lands on the demo.
 */
export async function grantProspectDemoAccess(
  email: string,
  days: number = PROSPECT_DEMO_DAYS,
): Promise<{ status: "invited" | "granted"; link: string; expiresAt: string }> {
  const base = demoAppUrl();
  if (!base) throw new Error("NEXT_PUBLIC_DEMO_APP_URL is not configured");
  const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
  const demoAccess: DemoAccessMetadata = { kind: "prospect", expiresAt, grantedAt: new Date().toISOString() };
  const link = `${base}/dashboard`;
  const clerk = await clerkClient();
  const existing = await clerk.users.getUserList({ emailAddress: [email.toLowerCase()] });
  const user = existing.data[0];
  if (user) {
    const prev = (user.publicMetadata as { demoAccess?: DemoAccessMetadata }).demoAccess;
    // Never downgrade staff to a prospect.
    if (prev?.kind !== "staff") {
      await clerk.users.updateUserMetadata(user.id, { publicMetadata: { demoAccess } });
    }
    return { status: "granted", link, expiresAt };
  }
  await clerk.invitations.createInvitation({
    emailAddress: email.toLowerCase(),
    publicMetadata: { demoAccess },
    redirectUrl: link,
    notify: true,
    ignoreExisting: true,
  });
  return { status: "invited", link, expiresAt };
}

/** A prospect (demo-only user) must not use the real app. */
export function isDemoProspect(publicMetadata: unknown): boolean {
  const access = (publicMetadata as { demoAccess?: DemoAccessMetadata } | null)?.demoAccess;
  return access?.kind === "prospect";
}
