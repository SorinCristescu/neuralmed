"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Home, MessageCircle, UserRound, type LucideIcon } from "lucide-react";

import { BrandLock } from "@/components/brand/brand-lock";
import { cn } from "@/lib/utils";

// The patient portal's frame (#142, DESIGN.md § 14). Desktop (≥ 1024px) is
// the cabinet app's shell: a 12.5rem sidebar with the portal's links, square.
// Phone and tablet are an app: a tab bar at the bottom, always there, and no
// hamburger. Each screen draws its own navigation bar (PortalScreen).

type Tab = { href: string; label: string; icon: LucideIcon; active: (path: string) => boolean };

const TABS: Tab[] = [
  { href: "/portal", label: "Acasă", icon: Home, active: (p) => p === "/portal" || p.startsWith("/portal/persoana") },
  { href: "/portal/programari", label: "Programări", icon: CalendarDays, active: (p) => p.startsWith("/portal/programari") },
  // Mesaje with the Recepție (#90): the badge counts the answers not read yet.
  { href: "/portal/mesaje", label: "Mesaje", icon: MessageCircle, active: (p) => p.startsWith("/portal/mesaje") },
  { href: "/portal/profil", label: "Profil", icon: UserRound, active: (p) => p.startsWith("/portal/profil") || p.startsWith("/portal/declaratii") },
];

export function PortalShell({
  account,
  unread = 0,
  children,
}: {
  account: { name: string; email: string | null };
  /** The Recepție's Mesaje not read yet, across the account. */
  unread?: number;
  children: React.ReactNode;
}) {
  const badge = (href: string) => (href === "/portal/mesaje" && unread > 0 ? unread : 0);
  const path = usePathname();
  return (
    <div className="nmp min-h-svh bg-[var(--p-ground)] text-foreground lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)]">
      <aside
        style={{ viewTransitionName: "nmp-sidebar" }}
        className="sticky top-0 hidden h-svh flex-col border-r border-border-muted bg-sidebar lg:flex"
      >
        <div className="flex h-14 shrink-0 items-center border-b border-border-muted pl-4">
          <BrandLock href="/portal" />
        </div>
        <nav aria-label="Portal" className="grid gap-2 px-2 pt-8">
          {TABS.map((t) => {
            const on = t.active(path);
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-8 items-center gap-2 px-2 font-mono text-xs font-medium uppercase tracking-[0.04em] transition-colors duration-150",
                  on ? "bg-primary text-white" : "text-foreground hover:bg-primary hover:text-white",
                )}
              >
                <t.icon aria-hidden className="size-4.5" />
                {t.label}
                {badge(t.href) > 0 && (
                  <span className={cn("ml-auto px-1.5 text-[10px] leading-5", on ? "bg-white text-primary" : "bg-primary text-white")} aria-label={`${badge(t.href)} necitite`}>
                    {badge(t.href)}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <Link href="/portal/profil" className="mt-auto grid gap-0.5 border-t border-border-muted p-4 transition-colors duration-150 hover:bg-surface-deep">
          <span className="truncate text-xs font-medium">{account.name}</span>
          {account.email && <span className="truncate font-mono text-[10px] text-muted-foreground">{account.email}</span>}
        </Link>
      </aside>

      <div className="min-w-0 pb-[calc(env(safe-area-inset-bottom)+76px)] lg:pb-0">{children}</div>

      <nav
        aria-label="Portal"
        style={{ viewTransitionName: "nmp-tabbar" }}
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border-muted bg-[var(--p-bar)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      >
        {TABS.map((t) => {
          const on = t.active(path);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={cn("flex min-h-[52px] flex-col items-center justify-center gap-0.5 pb-1 pt-1.5", on ? "text-primary" : "text-muted-foreground")}
            >
              <span className="relative">
                <t.icon aria-hidden className="size-[26px]" strokeWidth={on ? 2.1 : 1.6} />
                {badge(t.href) > 0 && (
                  <span
                    className="absolute -right-2 -top-1 min-w-4 rounded-full bg-destructive px-1 text-center font-mono text-[10px] leading-4 text-white"
                    aria-label={`${badge(t.href)} necitite`}
                  >
                    {badge(t.href)}
                  </span>
                )}
              </span>
              <span className="font-mono text-[10px] tracking-[0.01em]">{t.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
