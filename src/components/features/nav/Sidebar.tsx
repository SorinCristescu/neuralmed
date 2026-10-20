"use client";

import { OpenDemoLink } from "@/components/features/demo/OpenDemoLink";
import React from "react";
import Link from "next/link";

import { SidebarNav, type NavCaps } from "@/components/features/nav/SidebarNav";
import { UserCard } from "@/components/features/user/user-card";
import {
  Sidebar as SidebarRoot,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar";
import { BrandLock } from "@/components/brand/brand-lock";
import { MorphingLogo } from "@/components/brand/morphing-logo";

export type { NavCaps };

// App sidebar, built on the shadcn Sidebar primitive (SidebarProvider lives in
// the practice layout, which also renders the trigger in the top bar). Header:
// the NeuralMed wordmark, aligned with the top-bar breadcrumb. Content: the
// capability-scoped nav. Footer: the user card.
export function Sidebar({ caps }: { caps: NavCaps }) {
  const [hovered, setHovered] = React.useState(false);
  return (
    <SidebarRoot
      collapsible="icon"
      className="border-r border-border-muted w-(--sidebar-width)"
    >
      <SidebarHeader className="h-14 flex-row items-center border-b border-border-muted pl-4 group-data-[collapsible=icon]:px-1">
        {/* Wordmark expanded (440×91 source; use logo-simple.svg 392×48 at
            160×20 if the borderless variant is preferred); square mark
            (91×91) on the collapsed icon rail. */}
        <BrandLock className="group-data-[collapsible=icon]:hidden" />

        <Link
          href="/"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)}
          onBlur={() => setHovered(false)}
          className="hidden h-9 w-9 items-center justify-center bg-primary group-data-[collapsible=icon]:flex"
        >
          <MorphingLogo
            size={24}
            color="#ffffff"
            startAnimation={hovered}
            className="block"
          />
        </Link>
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
