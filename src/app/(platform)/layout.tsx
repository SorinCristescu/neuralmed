import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";

import { BreadcrumbTabProvider } from "@/components/features/nav/breadcrumb-tabs";
import { Topbar } from "@/components/features/nav/Topbar";
import { PlatformSidebar } from "@/components/features/platform-nav/PlatformSidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { platformUnreadCount } from "@/features/support/server/platform";

// Structural guard for the whole (platform) group. Two gates:
//   1. signed in (else Clerk sign-in), and
//   2. a platform staffer — env superAdmin OR an active platform_staff row.
// getPlatformContext returns null for anyone else; we notFound() rather than
// redirect so a plain practice member never learns the plane exists.
// Platform staff are keyed on user id, independent of any active practice org.
export default async function PlatformLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Pending sessions count as signed in, as in getPlatformContext.
  const { isAuthenticated, redirectToSignIn } = await auth({ treatPendingAsSignedOut: false });
  if (!isAuthenticated) {
    return redirectToSignIn();
  }

  const ctx = await getPlatformContext();
  if (!ctx) {
    notFound();
  }

  const caps = platformCaps(ctx);
  // Suport (#225): sesizări with a cabinet message the team has not read.
  const supportUnread = caps.support ? await platformUnreadCount() : 0;
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    // The shared nav components (Topbar → NotificationBell, breadcrumb-tabs)
    // are the only feature components used on BOTH this surface and the
    // cabinet, and they work only because both shells provide the same
    // context contract. That contract is THREE providers, not two — Radix
    // requires a TooltipProvider ancestor per tooltip, and its absence here
    // crashed the whole platform surface the moment NotificationBell grew a
    // tooltip. Keep this list in step with (practice)/layout.tsx.
    <TooltipProvider delayDuration={300}>
      <SidebarProvider defaultOpen={defaultOpen} className="h-svh overflow-hidden">
        <PlatformSidebar caps={caps} badges={{ "/platform/support": supportUnread }} />
        <BreadcrumbTabProvider>
          {/* relative: absolute bits deep in a page (Radix Select's hidden native
              select) are placed and clipped here, not on <body>, where they made the
              whole document scroll and hid the top bar. */}
          <div className="relative flex h-svh min-w-0 flex-1 flex-col overflow-hidden">
            <Topbar plane="platform" superAdmin={ctx.isSuperAdmin} />
            {children}
          </div>
        </BreadcrumbTabProvider>
      </SidebarProvider>
    </TooltipProvider>
  );
}
