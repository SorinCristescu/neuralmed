import { cookies } from "next/headers";
import { auth } from "@clerk/nextjs/server";

import { BreadcrumbTabProvider } from "@/components/features/nav/breadcrumb-tabs";
import { Sidebar, type NavCaps } from "@/components/features/nav/Sidebar";
import { Topbar } from "@/components/features/nav/Topbar";
import { OfflineManualNoteSync } from "@/components/features/scribe/OfflineManualNoteSync";
import { SidebarProvider } from "@/components/ui/sidebar";

// Navigation is capability-driven, not role-driven, so a member who is both an
// admin and a doctor sees the union of both. Capabilities come from the Clerk
// role plus permissions:
//   - clinical  (patients, medication): owner-physician, physician, or *any*
//     member holding org:clinical:practice — including an admin who also
//     practices (an "admin who is also a doctor").
//   - manage    (organization/admin page): owner or admin, or a member holding
//     org:business:manage.
//   - schedule  (shared calendar): any clinical member plus assistants.
// The permission checks fall back to the role so this works before the Clerk
// custom permissions are configured. This is UX scoping only — RLS is security.
const CLINICAL_ROLES = new Set(["org:owner", "org:physician"]);
const MANAGE_ROLES = new Set(["org:owner", "org:admin"]);

// Structural guard for the whole (practice) group: even if a new page's URL
// is missing from the proxy route matcher, it can never render for an
// unauthenticated visitor. Org-membership routing stays in src/proxy.ts.
export default async function PracticeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { isAuthenticated, redirectToSignIn, orgId, orgRole, has } =
    await auth();
  if (!isAuthenticated) {
    return redirectToSignIn();
  }

  // Persisted collapse state — read here to avoid a hydration flash.
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

  // No active practice yet: the dashboard renders the org-onboarding flow
  // full-screen — no sidebar.
  if (!orgId) {
    return children;
  }

  const role = orgRole ?? "";
  const clinical =
    CLINICAL_ROLES.has(role) ||
    (has?.({ permission: "org:clinical:practice" }) ?? false);
  const manage =
    MANAGE_ROLES.has(role) ||
    (has?.({ permission: "org:business:manage" }) ?? false);
  const caps: NavCaps = {
    clinical,
    manage,
    // Clinical members and assistants both work the calendar.
    schedule: clinical || role === "org:assistant",
  };

  // Viewport-locked shell on the shadcn SidebarProvider: the collapsible
  // sidebar is 100vh; the page column scrolls internally (pages keep their own
  // sticky headers). The trigger lives in the top bar.
  return (
    <SidebarProvider
      defaultOpen={defaultOpen}
      className="h-svh overflow-hidden"
    >
      <Sidebar caps={caps} />
      <BreadcrumbTabProvider>
        <div className="flex h-svh min-w-0 flex-1 flex-col overflow-hidden">
          <Topbar />
          {children}
        </div>
      </BreadcrumbTabProvider>
      {/* Replays offline manual notes on reconnect, from any page (physicians
          only — the server action forbids non-physicians regardless). */}
      {clinical && <OfflineManualNoteSync />}
    </SidebarProvider>
  );
}
