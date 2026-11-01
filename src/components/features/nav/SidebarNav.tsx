"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarClock,
  FileText,
  HandHelping,
  SlidersHorizontal,
  LayoutDashboard,
  type LucideIcon,
  MessageCircle,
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
import type { AppPage } from "@/lib/auth/capabilities";
import { cn } from "@/lib/utils";

// A member's navigation is driven by *capabilities*, not a single role, so a
// person who is both an admin and a doctor sees the union. Which page each
// member may open is decided once, in canOpen (src/lib/auth/capabilities.ts);
// the layout passes the result here.
export type NavCaps = Record<AppPage, boolean>;

/** A count shown beside a link, by href (Suport's unread replies, #224). */
export type NavBadges = Partial<Record<string, number>>;

// The demo deployment adds its own page (personas, recordings, reset).
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "1";

type NavItem = {
  href: string;
  label: string;
  /** What the page holds: the link's contextual hint (components/ui/hint.tsx). */
  hint: string;
  icon: LucideIcon;
  show: (caps: NavCaps) => boolean;
  /** Demo-only chrome: kept out of Documentație screenshots. */
  docHide?: boolean;
};

// Fixed top→bottom order (TASK-014); each member sees this order filtered to
// their capabilities. Hiding a link is UX only — the real scoping is RLS at
// the DB layer.
const NAV: NavItem[] = [
  {
    href: "/dashboard",
    label: "Azi",
    hint: "Programările de azi, fișele de revizuit și formularele în așteptare",
    icon: LayoutDashboard,
    show: (c) => c.today,
  },
  {
    href: "/appointments",
    label: "Programări",
    hint: "Calendarul cabinetului: programări noi și mutarea celor existente",
    icon: CalendarClock,
    show: (c) => c.appointments,
  },
  {
    href: "/patients",
    label: "Pacienți",
    hint: "Pacienții cabinetului, cu fișa, istoricul și documentele fiecăruia",
    icon: Users,
    show: (c) => c.patients,
  },
  // Mesaje with the patients (#90): the Recepție and the Admini.
  {
    href: "/mesaje",
    label: "Mesaje",
    hint: "Ce v-au scris pacienții din portal; răspundeți în numele recepției",
    icon: MessageCircle,
    show: (c) => c.messages,
  },
  {
    href: "/medications",
    label: "Medicație",
    hint: "Căutați un medicament în nomenclator și vedeți detaliile lui",
    icon: Pill,
    show: (c) => c.medications,
  },
  {
    href: "/forms",
    label: "Formulare",
    hint: "Consimțăminte, chestionare și documente-șablon ale cabinetului",
    // Physicians manage every template kind; admins the non-clinical ones
    // (consents, admin docs) — the forms pages re-check per kind.
    icon: FileText,
    show: (c) => c.forms,
  },
  {
    href: "/reports",
    label: "Rapoarte",
    hint: "Activitatea cabinetului: indicatori operaționali și clinici, plus exporturi",
    icon: BarChart3,
    show: (c) => c.reports,
  },
  // Notificări is deliberately absent: it lives in the top bar as a bell with
  // a live count, which surfaces waiting work instead of waiting to be found.
  {
    href: "/account",
    label: "Organizație",
    hint: "Datele cabinetului, membrii echipei, prețurile, recepția și CNAS",
    icon: Building2,
    show: (c) => c.organization,
  },
  // Suport (#224): the admins write to the NeuralMed team.
  {
    href: "/support",
    label: "Suport",
    hint: "Sesizări către echipa NeuralMed: erori, îmbunătățiri, funcționalități noi",
    icon: HandHelping,
    show: (c) => c.support,
  },
  // Documentație (docs/plans/documentatie.md): everyone; the tree inside is
  // cut to the member's role.
  {
    href: "/documentatie",
    label: "Documentație",
    hint: "Ghidul de utilizare NeuralMed, cu pașii pentru rolul dumneavoastră",
    icon: BookOpen,
    show: () => true,
  },
  // Demo deployment only: switch persona, recordings, reset. Every persona
  // sees it, so the presenter can always switch back.
  {
    href: "/demo-cabinet",
    label: "Configurator demo",
    hint: "Schimbați persona demo, alegeți înregistrările scribului sau resetați datele",
    icon: SlidersHorizontal,
    show: () => IS_DEMO,
    docHide: true,
  },
];

/** The menu a member sees, in order (exported for tests). */
export function navHrefsFor(caps: NavCaps): string[] {
  return NAV.filter((item) => item.show(caps)).map((item) => item.href);
}

export function SidebarNav({ caps, badges }: { caps: NavCaps; badges?: NavBadges }) {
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
            const badge = badges?.[item.href] ?? 0;
            return (
              <SidebarMenuItem key={item.href} data-doc-hide={item.docHide ? "" : undefined}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  // Shown expanded too, not only on the icon rail: it says
                  // what the page holds, which the label alone does not.
                  tooltip={{ children: item.hint, hidden: false }}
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
                    {badge > 0 && (
                      <span
                        className={cn(
                          "ml-auto px-1.5 font-mono text-[10px] leading-5",
                          active ? "bg-white text-primary" : "bg-primary text-white",
                        )}
                        aria-label={`${badge} necitite`}
                      >
                        {badge}
                      </span>
                    )}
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
