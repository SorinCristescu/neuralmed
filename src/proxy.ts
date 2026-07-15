import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// The (practice) route group is Clerk-org-protected (PRD § Repository
// Structure: "/(practice)/** requires active org membership"). Route groups
// don't appear in URLs, so protection is by path; src/app/(practice)/layout.tsx
// adds a structural auth guard so a new practice page is never accidentally
// public. (public) routes and the (patient) portal stay open — patient
// magic-link auth arrives in Phase 4.
const isPracticeRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/schedule(.*)",
  "/appointments(.*)",
  "/patients(.*)",
  "/medications(.*)",
  "/notifications(.*)",
  "/visits(.*)",
  "/forms(.*)",
  "/reports(.*)",
  "/settings(.*)",
  "/account(.*)",
  "/profile(.*)",
  "/organizations(.*)",
  "/onboarding(.*)",
]);

// The (platform) route group — NeuralMed's own staff control-plane. Platform
// staff are identified by clerk_user_id (env superAdmin OR a platform_staff
// row), NOT by an active practice org, so the org-gate below must NOT run for
// these routes. Membership authorization is a DB round-trip and belongs in
// src/app/(platform)/layout.tsx (getPlatformContext, fail closed) — the edge
// only enforces "signed in". Routes never overlap the practice matcher.
const isPlatformRoute = createRouteMatcher([
  "/today(.*)",
  "/clients(.*)",
  "/users(.*)",
  "/platform(.*)", // reserved namespace for later-milestone pages
]);

export default clerkMiddleware(async (auth, req) => {
  if (isPlatformRoute(req)) {
    await auth.protect(); // signed-in only; staff role check lives in the layout
    return; // skip the practice org-gate entirely
  }
  if (isPracticeRoute(req)) {
    const { orgId } = await auth.protect();
    // Signed in but no active practice: only /dashboard is reachable —
    // it hosts the organization selection/creation flow.
    if (!orgId && req.nextUrl.pathname !== "/dashboard") {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
