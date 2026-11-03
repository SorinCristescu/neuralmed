import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";

import { DEMO_PROSPECT_COOKIE } from "@/lib/demo/prospect-cookie";
import { DEMO_BLOCKED_API, DEMO_BLOCKED_PAGES, DEMO_REDIRECT_TO_MAIN, mainSiteUrl } from "@/lib/demo/blockedRoutes";
import { DEMO_WELCOME_PATH } from "@/lib/demo/entry";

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
  "/account(.*)",
  "/profile(.*)",
  "/organizations(.*)",
  "/onboarding(.*)",
  "/documentatie(.*)",
  "/demo-cabinet(.*)",
  "/support(.*)",
]);

// The (platform) route group — NeuralMed's own staff control-plane. Platform
// staff are identified by clerk_user_id (env superAdmin OR a platform_staff
// row), NOT by an active practice org, so the org-gate below must NOT run for
// these routes. Membership authorization is a DB round-trip and belongs in
// src/app/(platform)/layout.tsx (getPlatformContext, fail closed) — the edge
// only enforces "signed in". Every platform page lives under /platform/*, so
// one matcher covers the whole plane and it never overlaps the practice paths.
const isPlatformRoute = createRouteMatcher(["/platform(.*)"]);

// The (patient) portal (TASK-059): signed-in Clerk session (magic-link/email
// per dashboard config), NO org — the own-data patient RLS context (0032)
// does the authorization, keyed on the verified Clerk identity.
const isPortalRoute = createRouteMatcher(["/portal(.*)"]);

// The (kiosk) surface (W11): a waiting-room tablet, signed in as NOBODY. Its
// credential is an httpOnly device-token cookie resolved in the layout, not a
// Clerk session — see features/kiosk/server/device.ts.
//
// ⚠️ THIS BRANCH IS FUNCTIONALLY A NO-OP TODAY, AND IS HERE ON PURPOSE.
// `/kiosk` matches none of the three matchers above, so clerkMiddleware
// already lets it through. The branch exists so that (a) nobody later "fixes"
// the kiosk by adding /kiosk to isPracticeRoute, which would demand an org
// the tablet can never have, and (b) the fallthrough stays correct if a
// blanket auth.protect() is ever added at the end of this callback.
//
// `/kiosk(.*)` is disjoint from every existing matcher, so it widens nothing.
const isKioskRoute = createRouteMatcher(["/kiosk(.*)"]);

// Demo deployment (DEMO_MODE=1, docs/plans/cabinet-demo.md): only the
// practice app runs. The lists and the reasons live in src/lib/demo/blockedRoutes.ts.
const isDemoBlockedPage = createRouteMatcher(DEMO_BLOCKED_PAGES);
const isDemoBlockedApi = createRouteMatcher(DEMO_BLOCKED_API);
const isDemoMainSitePage = createRouteMatcher(DEMO_REDIRECT_TO_MAIN);

// Demo: the first page a visitor opens is the welcome page of Documentație
// (docs/plans/documentatie-demo.md). Remembered per browser for a year; the
// first open of a prospect's link starts there too (src/lib/demo/entry.ts).
const DEMO_WELCOMED_COOKIE = "nm_demo_welcomed";

function demoFirstVisit(req: NextRequest) {
  if (req.cookies.get(DEMO_WELCOMED_COOKIE)) return undefined;
  // Real page loads only: not prefetches, RSC requests or server actions.
  if (req.method !== "GET" || req.headers.get("sec-fetch-mode") !== "navigate") return undefined;
  const res = req.nextUrl.pathname.startsWith(DEMO_WELCOME_PATH)
    ? NextResponse.next()
    : NextResponse.redirect(new URL(DEMO_WELCOME_PATH, req.url));
  res.cookies.set(DEMO_WELCOMED_COOKIE, "1", { maxAge: 60 * 60 * 24 * 365, path: "/", sameSite: "lax" });
  return res;
}

export default clerkMiddleware(async (auth, req) => {
  if (process.env.DEMO_MODE === "1") {
    if (isDemoBlockedApi(req)) return new NextResponse(null, { status: 404 });
    if (isDemoBlockedPage(req)) return NextResponse.redirect(new URL("/dashboard", req.url));
    if (isDemoMainSitePage(req)) {
      return NextResponse.redirect(`${mainSiteUrl()}${req.nextUrl.pathname}${req.nextUrl.search}`);
    }
  }
  // First: the kiosk never has a Clerk session, so it must not be protected.
  if (isKioskRoute(req)) return;
  if (isPortalRoute(req)) {
    if (process.env.DEMO_MODE === "1") {
      // The demo Pacient (#95) is a staff or prospect session, often pending
      // (no organization chosen): signed in, like on the practice pages.
      const { isAuthenticated, redirectToSignIn } = await auth({ treatPendingAsSignedOut: false });
      if (!isAuthenticated) return redirectToSignIn();
      return;
    }
    await auth.protect(); // session only; patient binding + RLS live below
    return;
  }
  if (isPlatformRoute(req)) {
    // Signed-in only; the staff check lives in the layout. Pending sessions
    // count as signed in: platform staff are keyed on the user, not an org,
    // and treating them as signed out bounced /start → /platform → /sign-in.
    const { isAuthenticated, redirectToSignIn } = await auth({
      treatPendingAsSignedOut: false,
    });
    if (!isAuthenticated) return redirectToSignIn();
    return; // skip the practice org-gate entirely
  }
  if (isPracticeRoute(req)) {
    // Pending sessions (signed in, Clerk "choose organization" task not done —
    // e.g. after the browser restarts) count as signed in here. With Clerk's
    // default they read as signed OUT, so /dashboard bounced to /sign-in,
    // which then refused with "already signed in": a loop with no way out.
    const { isAuthenticated, orgId, redirectToSignIn } = await auth({
      treatPendingAsSignedOut: false,
    });
    if (!isAuthenticated) {
      // Demo: a prospect's browser whose access ended (their Clerk user is
      // gone) gets the page that says so, not a sign-in form.
      if (process.env.DEMO_MODE === "1" && req.cookies.get(DEMO_PROSPECT_COOKIE)) {
        return NextResponse.redirect(new URL("/demo/oprit?motiv=ended", req.url));
      }
      return redirectToSignIn();
    }
    // Signed in but no active practice: only /dashboard is reachable —
    // it hosts the organization selection/creation flow.
    // Demo deployment: staff and prospects have a personal demo cabinet and
    // no organization, so the org gate does not apply there.
    if (!orgId && req.nextUrl.pathname !== "/dashboard" && process.env.DEMO_MODE !== "1") {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
    if (process.env.DEMO_MODE === "1") return demoFirstVisit(req);
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
