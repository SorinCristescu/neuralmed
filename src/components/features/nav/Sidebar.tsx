"use client";

import { OpenDemoLink } from "@/components/features/demo/OpenDemoLink";
import { SidebarNav, type NavCaps } from "@/components/features/nav/SidebarNav";
import { UserCard } from "@/components/features/user/user-card";
import {
  Sidebar as SidebarRoot,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar";
import { SidebarBrand } from "@/components/brand/sidebar-brand";

export type { NavCaps };

// App sidebar, built on the shadcn Sidebar primitive (SidebarProvider lives in
// the practice layout, which also renders the trigger in the top bar). Header:
// the NeuralMed wordmark, aligned with the top-bar breadcrumb. Content: the
// capability-scoped nav. Footer: the user card.
export function Sidebar({ caps }: { caps: NavCaps }) {
  return (
    <SidebarRoot
      collapsible="icon"
      className="border-r border-border-muted w-(--sidebar-width)"
    >
      <SidebarHeader className="h-14 flex-row items-center border-b border-border-muted pl-4 group-data-[collapsible=icon]:px-1">
        <SidebarBrand />
      </SidebarHeader>
      <SidebarContent className="px-2 group-data-[collapsible=icon]:px-0">
        <SidebarNav caps={caps} />
      </SidebarContent>
      <SidebarFooter className="px-2 group-data-[collapsible=icon]:px-1">
        <OpenDemoLink variant="practice" />
        <UserCard />
      </SidebarFooter>
    </SidebarRoot>
  );
}
