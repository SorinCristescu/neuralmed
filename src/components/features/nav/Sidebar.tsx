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
// logo placeholder + wordmark, aligned with the top-bar breadcrumb. Content:
// the capability-scoped nav. Footer: the user card.
export function Sidebar({ caps }: { caps: NavCaps }) {
  return (
    <SidebarRoot collapsible="icon" className="border-none w-50">
      <SidebarHeader className="h-14 flex-row items-center gap-2 border-b border-border-muted px-4 group-data-[collapsible=icon]:pl-2">
        {/* Logo placeholder — swap for the real mark when available. */}
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center bg-primary font-mono text-[8px] font-bold uppercase tracking-[0.08em] text-primary-foreground"
        >
          LOGO
        </span>
        <span className="font-sans text-xl font-bold tracking-tight text-primary group-data-[collapsible=icon]:hidden">
          neuralmed
        </span>
      </SidebarHeader>
      <SidebarContent className="pl-1.5 group-data-[collapsible=icon]:pl-0">
        <SidebarNav caps={caps} />
      </SidebarContent>
      <SidebarFooter className="pl-1.5 pr-0 group-data-[collapsible=icon]:pl-1">
        <UserCard />
      </SidebarFooter>
    </SidebarRoot>
  );
}
