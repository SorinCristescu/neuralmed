import Image from "next/image";

import { SidebarNav, type NavCaps } from "@/components/features/nav/SidebarNav";
import { UserCard } from "@/components/features/user/user-card";
import {
  Sidebar as SidebarRoot,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar";

export type { NavCaps };

// App sidebar, built on the shadcn Sidebar primitive (SidebarProvider lives in
// the practice layout, which also renders the trigger in the top bar). Header:
// the NeuralMed wordmark, aligned with the top-bar breadcrumb. Content: the
// capability-scoped nav. Footer: the user card.
export function Sidebar({ caps }: { caps: NavCaps }) {
  return (
    <SidebarRoot
      collapsible="icon"
      className="border-r border-border-muted w-50"
    >
      <SidebarHeader className="h-14 flex-row items-center border-b border-border-muted pl-4 group-data-[collapsible=icon]:px-1">
        {/* Wordmark expanded (440×91 source; use logo-simple.svg 392×48 at
            160×20 if the borderless variant is preferred); square mark
            (91×91) on the collapsed icon rail. */}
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
        <SidebarNav caps={caps} />
      </SidebarContent>
      <SidebarFooter className="px-2 group-data-[collapsible=icon]:px-1">
        <UserCard />
      </SidebarFooter>
    </SidebarRoot>
  );
}
