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
    <SidebarRoot collapsible="icon" className="border-none w-50">
      <SidebarHeader className="h-14 flex-row items-center border-b border-border-muted px-4 group-data-[collapsible=icon]:px-1">
        {/* Full wordmark (440×91 source). Hidden on the icon rail — there is
            no square-mark asset yet; add one here when it exists. */}
        <Image
          src="/assets/logo-simple.svg"
          alt="NeuralMed"
          width={160}
          height={33}
          priority
          className="group-data-[collapsible=icon]:hidden"
        />
      </SidebarHeader>
      <SidebarContent className="px-2 group-data-[collapsible=icon]:px-1">
        <SidebarNav caps={caps} />
      </SidebarContent>
      <SidebarFooter className="px-2 group-data-[collapsible=icon]:px-1">
        <UserCard />
      </SidebarFooter>
    </SidebarRoot>
  );
}
