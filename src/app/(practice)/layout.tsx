import { auth } from "@clerk/nextjs/server";

import { Sidebar, type NavRole } from "@/components/features/nav/Sidebar";

// Clerk org role -> nav role. org:owner is the owner-physician (composite
// clinical+business role), so it gets the physician nav.
const NAV_ROLE: Record<string, NavRole> = {
  "org:owner": "physician",
  "org:physician": "physician",
  "org:assistant": "assistant",
  "org:admin": "admin",
};

// Structural guard for the whole (practice) group: even if a new page's URL
// is missing from the proxy route matcher, it can never render for an
// unauthenticated visitor. Org-membership routing stays in src/proxy.ts.
export default async function PracticeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { isAuthenticated, redirectToSignIn, orgId, orgRole } = await auth();
  if (!isAuthenticated) {
    return redirectToSignIn();
  }

  // No active practice yet: the dashboard renders the org-onboarding flow
  // full-screen — no sidebar.
  if (!orgId) {
    return children;
  }

  const role = NAV_ROLE[orgRole ?? ""] ?? "assistant";

  // Viewport-locked shell: the sidebar is always exactly 100vh; the page
  // column scrolls internally (pages keep their own sticky headers).
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar role={role} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {children}
      </div>
    </div>
  );
}
