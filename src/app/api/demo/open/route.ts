import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { demoAppUrl } from "@/lib/demo/access";
import { isDemo } from "@/lib/demo/mode";

// Practice → "Deschide cabinetul demo" (docs/plans/cabinet-demo.md §Step 8):
// opens the active cabinet's demo on the demo deployment. A 10-minute
// sign-in ticket for the same user and the active organization go along in
// the URL fragment to /demo/intra (no shared Clerk session on *.vercel.app).

export async function GET(req: Request) {
  if (isDemo()) return new NextResponse(null, { status: 404 });
  const { userId, orgId } = await auth();
  if (!userId || !orgId) return NextResponse.redirect(new URL("/dashboard", req.url));
  const base = demoAppUrl();
  if (!base) return NextResponse.json({ error: "demo_not_configured" }, { status: 503 });
  const clerk = await clerkClient();
  const ticket = await clerk.signInTokens.createSignInToken({ userId, expiresInSeconds: 600 });
  const hash = new URLSearchParams({ t: ticket.token, o: orgId });
  return NextResponse.redirect(`${base}/demo/intra#${hash}`);
}
