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

export default clerkMiddleware(async (auth, req) => {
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
