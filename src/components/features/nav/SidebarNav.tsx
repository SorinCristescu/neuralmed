"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarClock,
  FileText,
  FlaskConical,
  LayoutDashboard,
  type LucideIcon,
  Pill,
  Users,
} from "lucide-react";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

// A member's navigation is driven by *capabilities*, not a single role, so a
// person who is both an admin and a doctor (e.g. an owner-physician, or an
// admin who also holds org:clinical:practice) sees the union — clinical pages
// *and* the organization admin. The layout derives these from the Clerk role
// plus permissions.
export type NavCaps = {
  // Sees the shared calendar / appointments (physicians, assistants, owners).
  schedule: boolean;
  // Sees clinical pages: patients, medication (any doctor).
  clinical: boolean;
  // Sees the organization/admin page (owners, admins).
  manage: boolean;
  // Signs clinical content (doctors).
  physician: boolean;
  // Assistant without admin rights: Programări, Pacienți, Documentație only.
  assistantOnly: boolean;
};

// The demo deployment adds its own page (personas, recordings, reset).
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "1";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  show: (caps: NavCaps) => boolean;
};

// Fixed top→bottom order (TASK-014); each member sees this order filtered to
// their capabilities. Hiding a link is UX only — the real scoping is RLS at
// the DB layer.
const NAV: NavItem[] = [
  { href: "/dashboard", label: "Azi", icon: LayoutDashboard, show: (c) => !c.assistantOnly },
  {
    href: "/appointments",
    label: "Programări",
    icon: CalendarClock,
    show: (c) => c.schedule,
  },
  {
    href: "/patients",
    label: "Pacienți",
    icon: Users,
    show: (c) => c.clinical,
  },
  {
    href: "/medications",
    label: "Medicație",
    icon: Pill,
    show: (c) => c.clinical && !c.assistantOnly,
  },
  {
    href: "/forms",
    label: "Formulare",
    // Physicians manage every template kind; admins the non-clinical ones
    // (consents, admin docs) — the forms pages re-check per kind.
    icon: FileText,
    show: (c) => (c.clinical && !c.assistantOnly) || c.manage,
  },
  { href: "/reports", label: "Rapoarte", icon: BarChart3, show: (c) => !c.assistantOnly },
  // Notificări is deliberately absent: it lives in the top bar as a bell with
  // a live count, which surfaces waiting work instead of waiting to be found.
  {
    href: "/account",
    label: "Organizație",
    icon: Building2,
    show: (c) => (c.clinical && !c.assistantOnly) || c.manage,
  },
  // Documentație (docs/plans/documentatie.md): everyone; the tree inside is
  // cut to the member's role.
  { href: "/documentatie", label: "Documentație", icon: BookOpen, show: () => true },
  // Demo deployment only: switch persona, recordings, reset. Every persona
  // sees it, so the presenter can always switch back.
  { href: "/demo-cabinet", label: "Demo", icon: FlaskConical, show: () => IS_DEMO },
];

/** The menu a member sees, in order (exported for tests). */
export function navHrefsFor(caps: NavCaps): string[] {
  return NAV.filter((item) => item.show(caps)).map((item) => item.href);
}

export function SidebarNav({ caps }: { caps: NavCaps }) {
  const pathname = usePathname();

  return (
    // Top padding drops the first link down so its text lines up horizontally
    // with the first page tab. Tabs sit at pt-6 + the trigger's py-3; the menu
    // button is h-8 centered, so 20px here (+ SidebarContent's p-2) matches.
    <SidebarGroup className="pt-8">
      <SidebarGroupContent>
        {/* ~8px between links. */}
        <SidebarMenu className="gap-2">
          {NAV.filter((item) => item.show(caps)).map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  // DS override: flat, mono uppercase; both hover and the
                  // active link turn indigo — text *and* icon (the icon
                  // inherits currentColor). No accent fill in any state.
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
                    {/* Enlarged over the button's default size-4 (16px);
                        important beats the button's [&_svg]:size-4. */}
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
