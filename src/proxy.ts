import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// The (practice) route group is Clerk-org-protected (PRD § Repository
// Structure). Route groups don't appear in URLs, so protection is by path.
// (public) routes and the (patient) portal stay open — patient magic-link
// auth arrives in Phase 4.
const isPracticeRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/schedule(.*)",
  "/patients(.*)",
  "/visits(.*)",
  "/forms(.*)",
  "/reports(.*)",
  "/settings(.*)",
]);

export default clerkMiddleware(async (auth, req) => {
  if (isPracticeRoute(req)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
