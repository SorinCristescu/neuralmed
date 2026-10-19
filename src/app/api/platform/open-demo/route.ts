import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { getPlatformContext } from "@/lib/auth/platform-context";
import { demoAppUrl, grantStaffDemoAccess } from "@/lib/demo/access";

// Platform → "Cabinetul meu demo" (docs/plans/cabinet-demo.md §Step 8):
// marks the staff member's Clerk user for a personal demo cabinet and opens
// the demo deployment. Platform staff only.

export async function GET() {
  const ctx = await getPlatformContext();
  const { userId } = await auth();
  if (!ctx || !userId) return new NextResponse(null, { status: 404 });
  const base = demoAppUrl();
  if (!base) return NextResponse.json({ error: "demo_not_configured" }, { status: 503 });
  await grantStaffDemoAccess(userId);
  return NextResponse.redirect(`${base}/dashboard`);
}
