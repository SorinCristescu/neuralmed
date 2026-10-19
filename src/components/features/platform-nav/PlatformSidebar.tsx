import { OpenDemoLink } from "@/components/features/demo/OpenDemoLink";
import Image from "next/image";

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
// platform-scoped nav. Header wordmark + user-card footer are reused unchanged.
export function PlatformSidebar({ caps }: { caps: PlatformCaps }) {
  return (
    <SidebarRoot collapsible="icon" className="border-r border-border-muted w-50">
      <SidebarHeader className="h-14 flex-row items-center border-b border-border-muted pl-4 group-data-[collapsible=icon]:px-1">
        <Image
          src="/assets/logo-wordmark.svg"
          alt="NeuralMed"
          width={165}
          height={45}
          priority
          className="group-data-[collapsible=icon]:hidden"
        />
        <Image
          src="/assets/logo-small.svg"
          alt="NeuralMed"
          width={45}
          height={45}
          priority
          className="hidden group-data-[collapsible=icon]:block"
        />
      </SidebarHeader>
      <SidebarContent className="px-2 group-data-[collapsible=icon]:px-0">
        <PlatformSidebarNav caps={caps} />
      </SidebarContent>
      <SidebarFooter className="px-2 group-data-[collapsible=icon]:px-1">
        <OpenDemoLink variant="platform" />
        <UserCard />
      </SidebarFooter>
    </SidebarRoot>
  );
}
