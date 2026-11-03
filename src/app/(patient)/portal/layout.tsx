import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { DemoPortalBar } from "@/components/features/demo/DemoPortalBar";
import { isDemo } from "@/lib/demo/mode";
import { isDemoPatient } from "@/lib/demo/patient";
import { DEMO_PATIENT } from "@/lib/demo/personas";

import { PortalShell } from "@/components/features/portal/shell/PortalShell";
import { PortalThemeScript } from "@/components/features/portal/shell/PortalTheme";
import { portalUnreadCount } from "@/features/messages/server/portal";
import { portalContextFromClerk } from "@/features/portal/server/actions";

import "./portal.css";

// The portal installs as its own app, «NeuralMed», separate from the
// cabinet app's manifest (#89): it starts in /portal and stays there.
export const metadata = {
  manifest: "/portal.webmanifest",
  appleWebApp: { capable: true, title: "NeuralMed", statusBarStyle: "default" as const },
};

// The patient portal's frame (#142, DESIGN.md § 14): the cabinet app's shell
// on desktop, a native app with a bottom tab bar on phone and tablet.
//
// ⚠️ DELIBERATELY NOT THE PRACTICE SHELL. No practice sidebar, breadcrumbs
// provider, notification bell or assistant launcher: a patient is not a user
// of the clinical application. PortalShell draws the same look from its own
// parts, so nothing of the practice layout's provider contract (SidebarContext,
// BreadcrumbTrailContext, TooltipProvider) is inherited here.

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // The demo shows the portal as its Pacient persona only (#95); a cabinet
  // persona picks it in Configurator demo.
  const demo = isDemo();
  if (demo && !(await isDemoPatient())) redirect("/demo-cabinet");
  const user = demo ? null : await currentUser();
  const email = demo ? DEMO_PATIENT.email : (user?.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ?? null);
  const name = demo ? DEMO_PATIENT.displayName : [user?.firstName, user?.lastName].filter(Boolean).join(" ") || email || "Contul meu";
  // The Mesaje tab's badge (#90). A count is never worth a broken portal.
  const ctx = user || demo ? await portalContextFromClerk().catch(() => null) : null;
  const unread = ctx ? await portalUnreadCount(ctx).catch(() => 0) : 0;
  return (
    <>
      <PortalThemeScript />
      {demo && <DemoPortalBar patientName={DEMO_PATIENT.displayName} />}
      <PortalShell account={{ name, email }} unread={unread}>
        {children}
      </PortalShell>
    </>
  );
}
