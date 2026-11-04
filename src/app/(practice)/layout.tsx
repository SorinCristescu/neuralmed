import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";

import { BreadcrumbTabProvider } from "@/components/features/nav/breadcrumb-tabs";
import { ParafaMissingBanner } from "@/components/features/nav/ParafaMissingBanner";
import { Sidebar, type NavCaps } from "@/components/features/nav/Sidebar";
import { Topbar } from "@/components/features/nav/Topbar";
import { OfflineManualNoteSync } from "@/components/features/scribe/OfflineManualNoteSync";
import { LastPageTracker } from "@/components/features/support/LastPageTracker";
import { unreadCountForPractice } from "@/features/support/server/tickets";
import { AssistantLauncher } from "@/features/assistant/components/AssistantLauncher";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  canClinical,
  canOpen,
  isPhysician,
  type AppPage,
} from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { isSuperAdmin } from "@/lib/auth/platform-capabilities";
import { DemoFrameMarker } from "@/components/features/demo/DemoFrameMarker";
import { DemoIdentityProvider } from "@/components/features/demo/DemoIdentity";
import { DemoNoAccess, DemoPreparing } from "@/components/features/demo/DemoScreens";
import { DemoAccessError, DemoPreparingError, demoAccessEnded } from "@/lib/demo/cabinet";
import { MemberSuspended } from "@/components/features/members/MemberSuspended";
import { MemberSuspendedError } from "@/features/members/access";
import { isDemo } from "@/lib/demo/mode";
import { getDemoIdentity } from "@/lib/demo/identity";
import { practiceShellKeys } from "@/lib/practice-shell-keys";
import { TeleconsultLiveProvider } from "@/components/features/telemedicine/live/TeleconsultLive";
import { DoctorCallLoader } from "@/components/features/telemedicine/call/DoctorCallLoader";
import { Suspense } from "react";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";

// Navigation is capability-driven, not role-driven, so a member who is both an
// admin and a doctor sees the union of both. Capabilities come from the DB
// practice context (isAdmin/clinicalRole), not Clerk org role/permissions —
// this is UX scoping only, RLS is security.

// Structural guard for the whole (practice) group: even if a new page's URL
// is missing from the proxy route matcher, it can never render for an
// unauthenticated visitor. Org-membership routing stays in src/proxy.ts.
export default async function PracticeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Pending sessions (org not chosen yet) are signed in — see src/proxy.ts.
  const { isAuthenticated, redirectToSignIn, orgId, userId } = await auth({
    treatPendingAsSignedOut: false,
  });
  if (!isAuthenticated) {
    return redirectToSignIn();
  }

  // Persisted collapse state — read here to avoid a hydration flash.
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

  // No active practice yet: the dashboard renders the org-onboarding flow
  // full-screen — no sidebar. (The demo deployment resolves a cabinet for
  // staff and prospects without an organization; see below.)
  if (!orgId && !isDemo()) {
    return children;
  }

  // Demo deployment: the cabinet may still be seeding, or the visitor may
  // have no demo cabinet at all (docs/plans/cabinet-demo.md).
  let ctx;
  try {
    ctx = await getPracticeContext();
  } catch (err) {
    if (err instanceof DemoPreparingError) return <DemoPreparing />;
    if (err instanceof MemberSuspendedError) return <MemberSuspended demo={isDemo()} />;
    if (err instanceof DemoAccessError) {
      // A prospect whose link expired or was revoked: the page that says so
      // and how to ask for a new one.
      if (await demoAccessEnded()) redirect("/demo/oprit?motiv=ended");
      return <DemoNoAccess />;
    }
    throw err;
  }
  // Demo deployment: the persona and the demo cabinet stand in for the Clerk
  // user and organisation on Profil, Organizație and the shell.
  const demoIdentity = isDemo() ? await getDemoIdentity(ctx) : null;
  const pages: AppPage[] = ["today", "appointments", "patients", "messages", "medications", "forms", "reports", "organization", "support"];
  const caps = Object.fromEntries(pages.map((p) => [p, canOpen(ctx, p)])) as NavCaps;
  // Suport (#224): the sesizări with a reply from the NeuralMed team not read
  // yet. Not in the demo, whose sesizări live in production (#228): the
  // Suport page shows them there, without a relay call on every navigation.
  const supportUnread = caps.support && !isDemo() ? await unreadCountForPractice(ctx.practiceId) : 0;
  const shellKeys = practiceShellKeys(ctx);

  // Viewport-locked shell on the shadcn SidebarProvider: the collapsible
  // sidebar is 100vh; the page column scrolls internally (pages keep their own
  // sticky headers). The trigger lives in the top bar.
  return (
    // ONE tooltip provider for the whole shell. Radix needs an ancestor
    // provider per tooltip, and there were three islands about to grow their
    // own; a single one also shares the skip-delay, so moving between adjacent
    // hints does not re-pay the open delay each time.
    <DemoIdentityProvider value={demoIdentity}>
    <TooltipProvider delayDuration={300}>
      <SidebarProvider
        defaultOpen={defaultOpen}
        className="h-svh overflow-hidden"
        // The demo's extra "Configurator demo" link needs 8px more to fit.
        style={isDemo() ? ({ "--sidebar-width": "13rem" } as React.CSSProperties) : undefined}
      >
        <Sidebar caps={caps} badges={{ "/support": supportUnread }} />
        {isDemo() && <DemoFrameMarker />}
        <BreadcrumbTabProvider>
          {/* Keyed on the practice: switching the cabinet (OrgSwitcher →
              setActive + router.refresh) re-runs the server tree, but React
              keeps client state for components that stay mounted — every
              `useState(initialX)` and mount-only effect under here would
              keep showing the previous cabinet. A new key remounts the whole
              page column, so each island restarts from the new server props.
              See docs/audit-org-switch-staleness.md. */}
          {/* The member is part of the key too: in the demo, switching persona
              changes the member inside the same cabinet. */}
          {/* Sibling keys must differ (practiceShellKeys): with equal keys
              React kept the old column next to the new one. */}
          {/* relative: absolute bits deep in a page (Radix Select's hidden native
              select) are placed and clipped here, not on <body>, where they
              made the whole document scroll and hid the top bar. */}
          <div
            key={shellKeys.column}
            className="relative flex h-svh min-w-0 flex-1 flex-col overflow-hidden"
          >
            <Topbar superAdmin={isSuperAdmin(userId)} canSwitchCabinet={ctx.isAdmin} />
            <ParafaMissingBanner ctx={ctx} />
            {/* Pre-fills a sesizare's «Ecran» (#224); inside the keyed column. */}
            {caps.support && <LastPageTracker />}
            {/* Teleconsultații (#253): the live state for Azi and the calendar,
                and the doctor's chime when a patient waits. Inside the keyed
                column, so a cabinet switch starts it over. */}
            {/* The page beside the doctor's call dock (?teleconsult=, #253):
                the dock is here, outside the page's loading boundary, so a
                navigation inside the Fișa keeps the call (#255). */}
            <div className="flex min-h-0 flex-1">
              <div className="flex min-w-0 flex-1 flex-col">
                {telemedicineEnabled() ? <TeleconsultLiveProvider>{children}</TeleconsultLiveProvider> : children}
              </div>
              {telemedicineEnabled() && isPhysician(ctx) && (
                <Suspense fallback={null}>
                  <DoctorCallLoader />
                </Suspense>
              )}
            </div>
          </div>
          {/* Ask NeuralMed launcher (TASK-102): physicians only — the server
            action forbids everyone else regardless. Inside the breadcrumb
            provider so a question carries where the doctor is ("ce văd
            aici?"), but outside the keyed column, so it survives navigation. */}
          {/* Same key: the launcher fetches its config once on mount and the
              panel holds the conversation — both belong to ONE cabinet. */}
          {/* Keyed on the member too: a demo persona switch is a new doctor, so the
              chat (and its greeting) starts over. */}
          {isPhysician(ctx) && (
            <div className="contents" data-demo-frame-hide>
              <AssistantLauncher key={shellKeys.assistant} />
            </div>
          )}
        </BreadcrumbTabProvider>
        {/* Replays offline manual notes on reconnect, from any page (physicians
          only — the server action forbids non-physicians regardless). */}
        {canClinical(ctx) && <OfflineManualNoteSync />}
      </SidebarProvider>
    </TooltipProvider>
    </DemoIdentityProvider>
  );
}
