"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { Clock } from "@/components/features/nav/Clock";
import { NotificationBell } from "@/components/features/nav/NotificationBell";
import { OrgSwitcher } from "@/components/features/org/org-switcher";
import { platformSection } from "@/components/features/platform-nav/PlatformSidebarNav";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Hint } from "@/components/ui/hint";
import { SidebarTrigger } from "@/components/ui/sidebar";

// Page labels for the breadcrumb. Exact-path first, then longest matching
// prefix (so nested routes like /organizations/new resolve), then a titled
// fallback from the first segment.
const PAGE_LABELS: Record<string, string> = {
  "/dashboard": "Azi",
  "/appointments": "Programări",
  "/patients": "Pacienți",
  "/mesaje": "Mesaje",
  "/medications": "Medicație",
  "/reports": "Rapoarte",
  "/notifications": "Notificări",
  "/account": "Organizație",
  "/profile": "Profil",
  "/schedule": "Program",
  "/forms": "Formulare",
  "/documentatie": "Documentație",
  "/support": "Suport",
  "/demo-cabinet": "Configurator demo",
  "/organizations/new": "Organizație nouă",
};

function pageLabel(pathname: string): string {
  if (PAGE_LABELS[pathname]) return PAGE_LABELS[pathname];
  const firstSegment = `/${pathname.split("/")[1] ?? ""}`;
  if (PAGE_LABELS[firstSegment]) return PAGE_LABELS[firstSegment];
  const raw = firstSegment.replace("/", "");
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "NeuralMed";
}

// The route the section label points at. An exact match is its own section
// (/organizations/new); anything else falls back to the first segment, which
// is what turns /patients/<id> into a link back to /patients.
function sectionHref(pathname: string): string {
  if (PAGE_LABELS[pathname]) return pathname;
  return `/${pathname.split("/")[1] ?? ""}`;
}

// Top bar of the practice and platform shells. Sits on the same level as the
// NeuralMed wordmark in the sidebar and hosts the breadcrumb: root › current
// page › whatever the page reports (record, tab). The practice root is the
// organization switcher (a menu for admins, the name for everyone else); the
// platform has no cabinet, so its root reads "Platformă" and the page labels
// come from the platform nav. For the superAdmin that root is a switcher on
// both planes (Platformă / cabinets / Demo); everyone else on the platform
// sees plain text. Sign-out lives on /profile, beside that page's tabs — it
// is an account action, not a per-page one.
export function Topbar({
  plane = "practice",
  superAdmin = false,
  canSwitchCabinet = true,
}: {
  plane?: "practice" | "platform";
  superAdmin?: boolean;
  canSwitchCabinet?: boolean;
}) {
  const pathname = usePathname();
  const trail = useBreadcrumbTrail();
  const platform = plane === "platform" ? platformSection(pathname) : null;
  const label = plane === "platform" ? (platform?.label ?? "Platformă") : pageLabel(pathname);
  const href = plane === "platform" ? (platform?.href ?? "/platform/today") : sectionHref(pathname);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border-muted bg-background pl-2 pr-4">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger className="-ml-1 shrink-0" />
        <Breadcrumb>
          <BreadcrumbList className="font-mono text-xs uppercase tracking-[0.04em]">
            <BreadcrumbItem>
              {plane === "platform" && !superAdmin ? (
                <BreadcrumbLink asChild>
                  <Link href="/platform/today">Platformă</Link>
                </BreadcrumbLink>
              ) : (
                <OrgSwitcher plane={plane} superAdmin={superAdmin} canSwitch={canSwitchCabinet} />
              )}
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              {trail.length > 0 ? (
                // Links to the SECTION root, not `pathname`: on a record page
                // (/patients/<id>) the "Pacienți" crumb must go back to the
                // list, not to the record you are already looking at.
                <Hint text={`Înapoi la ${label}`} side="bottom">
                  <BreadcrumbLink asChild className="truncate">
                    <Link href={href}>{label}</Link>
                  </BreadcrumbLink>
                </Hint>
              ) : (
                <BreadcrumbPage className="truncate">{label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {trail.map((crumb) => (
              <React.Fragment key={crumb}>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage className="truncate">{crumb}</BreadcrumbPage>
                </BreadcrumbItem>
              </React.Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      {/* Notificări left the sidebar and lives here: a link nobody looks at
          cannot tell you something is waiting, whereas a bell in the shell
          can. */}
      <div className="flex shrink-0 items-center gap-3">
        <NotificationBell panel={plane !== "platform"} />
        <Clock />
      </div>
    </header>
  );
}
