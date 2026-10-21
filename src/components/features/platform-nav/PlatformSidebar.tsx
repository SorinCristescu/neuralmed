import { SidebarBrand } from "@/components/brand/sidebar-brand";
import { OpenDemoLink } from "@/components/features/demo/OpenDemoLink";
import { PlatformSidebarNav } from "@/components/features/platform-nav/PlatformSidebarNav";
import { UserCard } from "@/components/features/user/user-card";
import {
  Sidebar as SidebarRoot,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar";
import type { PlatformCaps } from "@/lib/auth/platform-capabilities";

// Platform HQ sidebar — same shadcn shell as the practice Sidebar, with the
// platform-scoped nav. The logo header and the user-card footer are the
// practice shell's own components.
export function PlatformSidebar({ caps }: { caps: PlatformCaps }) {
  return (
    <SidebarRoot collapsible="icon" className="border-r border-border-muted w-50">
      <SidebarHeader className="h-14 flex-row items-center border-b border-border-muted pl-4 group-data-[collapsible=icon]:px-1">
        <SidebarBrand href="/platform/today" />
      </SidebarHeader>
      <SidebarContent className="px-2 group-data-[collapsible=icon]:px-0">
        <PlatformSidebarNav caps={caps} />
      </SidebarContent>
      <SidebarFooter className="px-2 group-data-[collapsible=icon]:px-1">
        <OpenDemoLink variant="platform" />
        <UserCard href="/platform/profile" />
      </SidebarFooter>
    </SidebarRoot>
  );
}
