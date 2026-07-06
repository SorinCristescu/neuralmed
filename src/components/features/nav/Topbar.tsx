"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { LogOut } from "lucide-react";

import { useBreadcrumbTab } from "@/components/features/nav/breadcrumb-tabs";
import { OrgSwitcher } from "@/components/features/org/org-switcher";
import { NMButton } from "@/components/nm/button";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { SidebarTrigger } from "@/components/ui/sidebar";

// Page labels for the breadcrumb. Exact-path first, then longest matching
// prefix (so nested routes like /organizations/new resolve), then a titled
// fallback from the first segment.
const PAGE_LABELS: Record<string, string> = {
  "/dashboard": "Azi",
  "/appointments": "Programări",
  "/patients": "Pacienți",
  "/medications": "Medicație",
  "/reports": "Rapoarte",
  "/notifications": "Notificări",
  "/account": "Organizație",
  "/settings": "Setări",
  "/profile": "Profil",
  "/schedule": "Program",
  "/forms": "Formulare",
  "/organizations/new": "Organizație nouă",
};

function pageLabel(pathname: string): string {
  if (PAGE_LABELS[pathname]) return PAGE_LABELS[pathname];
  const firstSegment = `/${pathname.split("/")[1] ?? ""}`;
  if (PAGE_LABELS[firstSegment]) return PAGE_LABELS[firstSegment];
  const raw = firstSegment.replace("/", "");
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "NeuralMed";
}

// Top bar of the practice shell. Sits on the same level as the NeuralMed
// wordmark in the sidebar and hosts the breadcrumb: organization switcher ›
// current page › (future) sections/tabs.
export function Topbar() {
  const pathname = usePathname();
  const { signOut } = useClerk();
  const label = pageLabel(pathname);
  const tab = useBreadcrumbTab();

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border-muted bg-background pl-2 pr-4">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger className="-ml-1 shrink-0" />
        <Breadcrumb>
          <BreadcrumbList className="font-mono text-xs uppercase tracking-[0.04em]">
            <BreadcrumbItem>
              <OrgSwitcher />
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              {tab ? (
                <BreadcrumbLink asChild className="truncate">
                  <Link href={pathname}>{label}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className="truncate">{label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {tab && (
              <>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage className="truncate">{tab}</BreadcrumbPage>
                </BreadcrumbItem>
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <NMButton
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => signOut({ redirectUrl: "/" })}
      >
        <LogOut aria-hidden />
        Deconectare
      </NMButton>
    </header>
  );
}
