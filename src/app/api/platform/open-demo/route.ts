import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { getPlatformContext } from "@/lib/auth/platform-context";
import { demoAppUrl, grantStaffDemoAccess } from "@/lib/demo/access";
import { demoEntryUrl } from "@/lib/demo/entry";

// The superAdmin's Demo in the workspace switcher (the header dropdown;
// docs/plans/cabinet-demo.md §Step 8): marks the staff member's
// Clerk user for a personal demo cabinet and opens the demo deployment.
// The deployments share no Clerk session on *.vercel.app, so a 10-minute
// sign-in ticket for the same user goes along, in the URL fragment, to
// /demo/intra. Platform staff only.

export async function GET() {
  const ctx = await getPlatformContext();
  const { userId } = await auth({ treatPendingAsSignedOut: false });
  if (!ctx || !userId) return new NextResponse(null, { status: 404 });
  const base = demoAppUrl();
  if (!base) return NextResponse.json({ error: "demo_not_configured" }, { status: 503 });
  await grantStaffDemoAccess(userId);
  const clerk = await clerkClient();
  const ticket = await clerk.signInTokens.createSignInToken({ userId, expiresInSeconds: 600 });
  return NextResponse.redirect(demoEntryUrl(base, ticket.token, {}));
}
