"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Building2,
  CreditCard,
  Database,
  FileStack,
  Headset,
  LayoutDashboard,
  LineChart,
  Mail,
  Megaphone,
  type LucideIcon,
  UserCog,
  Users,
  Workflow,
} from "lucide-react";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import type { PlatformCaps } from "@/lib/auth/platform-capabilities";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  show: (caps: PlatformCaps) => boolean;
};

// Platform HQ navigation, capability-scoped. Milestone 1 ships Azi / Clienți /
// Pacienți / Echipa; later-milestone links (Campanii, Facturare, Financiar,
// Rapoarte, Notificări, Programări) are added here as each
// milestone lands — no empty pages scaffolded ahead of time.
const PLATFORM_NAV: NavItem[] = [
  { href: "/platform/today", label: "Azi", icon: LayoutDashboard, show: () => true },
  { href: "/platform/clients", label: "Clienți", icon: Building2, show: (c) => c.clients },
  { href: "/platform/emails", label: "Emailuri", icon: Mail, show: (c) => c.clients },
  { href: "/platform/users", label: "Pacienți", icon: Users, show: (c) => c.users },
  { href: "/platform/databases", label: "Baze de date", icon: Database, show: (c) => c.databases },
  { href: "/platform/templates", label: "Șabloane", icon: FileStack, show: (c) => c.databases },
  { href: "/platform/campaigns", label: "Campanii", icon: Megaphone, show: (c) => c.campaigns },
  { href: "/platform/billing", label: "Facturare", icon: CreditCard, show: (c) => c.billing },
  { href: "/platform/financial", label: "Financiar", icon: LineChart, show: (c) => c.billing },
  { href: "/platform/reports", label: "Rapoarte", icon: BarChart3, show: () => true },
  {
    href: "/platform/settings",
    label: "Echipa",
    icon: UserCog,
    show: (c) => c.isSuperAdmin, // staff invites live here
  },
  { href: "/platform/automations", label: "Automatizări", icon: Workflow, show: (c) => c.workflows },
  { href: "/platform/reception", label: "Configurare recepție", icon: Headset, show: (c) => c.reception },
];

// Platform pages reached from elsewhere than this nav (the user card).
const OTHER_PAGES = [{ href: "/platform/profile", label: "Profil" }];

// The page a platform path belongs to: the top bar's section crumb.
export function platformSection(pathname: string): { href: string; label: string } | null {
  const item = [...PLATFORM_NAV, ...OTHER_PAGES].find(
    (i) => pathname === i.href || pathname.startsWith(`${i.href}/`),
  );
  return item ? { href: item.href, label: item.label } : null;
}

export function PlatformSidebarNav({ caps }: { caps: PlatformCaps }) {
  const pathname = usePathname();

  return (
    <SidebarGroup className="pt-8">
      <SidebarGroupContent>
        <SidebarMenu className="gap-2">
          {PLATFORM_NAV.filter((item) => item.show(caps)).map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  className={cn(
                    "px-2 rounded-none bg-transparent! font-mono text-xs font-medium uppercase tracking-[0.04em]",
                    "hover:bg-primary! hover:text-white!",
                    active ? "text-white! bg-primary!" : "text-foreground!",
                  )}
                >
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                  >
                    <item.icon aria-hidden className="size-4.5!" />
                    <span>{item.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
