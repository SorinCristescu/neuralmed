import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// The (practice) route group is Clerk-org-protected (PRD § Repository
// Structure: "/(practice)/** requires active org membership"). Route groups
// don't appear in URLs, so protection is by path; src/app/(practice)/layout.tsx
// adds a structural auth guard so a new practice page is never accidentally
// public. (public) routes stay open; the (patient) portal is session-gated
// below (TASK-059).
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

// The (patient) portal (TASK-059): signed-in Clerk session (magic-link/email
// per dashboard config), NO org — the own-data patient RLS context (0032)
// does the authorization, keyed on the verified Clerk identity.
const isPortalRoute = createRouteMatcher(["/portal(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isPortalRoute(req)) {
    await auth.protect(); // session only; patient binding + RLS live below
    return;
  }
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
