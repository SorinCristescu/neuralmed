import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";

import { BreadcrumbTabProvider } from "@/components/features/nav/breadcrumb-tabs";
import { Topbar } from "@/components/features/nav/Topbar";
import { PlatformSidebar } from "@/components/features/platform-nav/PlatformSidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { platformCaps } from "@/lib/auth/platform-capabilities";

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
  const { isAuthenticated, redirectToSignIn } = await auth();
  if (!isAuthenticated) {
    return redirectToSignIn();
  }

  const ctx = await getPlatformContext();
  if (!ctx) {
    notFound();
  }

  const caps = platformCaps(ctx);
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    <SidebarProvider defaultOpen={defaultOpen} className="h-svh overflow-hidden">
      <PlatformSidebar caps={caps} />
      <BreadcrumbTabProvider>
        <div className="flex h-svh min-w-0 flex-1 flex-col overflow-hidden">
          <Topbar />
          {children}
        </div>
      </BreadcrumbTabProvider>
    </SidebarProvider>
  );
}
