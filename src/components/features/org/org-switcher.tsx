"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useOrganization, useOrganizationList } from "@clerk/nextjs";
import { DropdownMenu } from "radix-ui";

import { cn } from "@/lib/utils";

// The demo deployment (docs/plans/cabinet-demo.md). Unset: Demo shows as
// coming soon.
const DEMO_APP_URL = process.env.NEXT_PUBLIC_DEMO_APP_URL?.replace(/\/+$/, "");

const ITEM =
  "flex cursor-pointer items-center gap-2 px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground outline-none data-highlighted:bg-surface-card";

// Cabinet switcher — the first crumb of the top-bar breadcrumb. Closed: the
// active cabinet's name + logo. Open: the other cabinets (if any) + "new
// cabinet". Custom NM styling on the Radix primitive; no Clerk prebuilt UI.
//
// For the superAdmin it is the switch between the three places, on both
// planes: Platformă, each of their cabinets in the app, and Demo — the
// current one ticked. On the platform (`plane="platform"`) it reads
// "Platformă"; picking a cabinet opens it in the app.
export function OrgSwitcher({
  plane = "practice",
  superAdmin = false,
}: {
  plane?: "practice" | "platform";
  superAdmin?: boolean;
}) {
  const { organization } = useOrganization();
  const { isLoaded, setActive, userMemberships } = useOrganizationList({
    userMemberships: { infinite: true },
  });
  const router = useRouter();
  const pathname = usePathname();
  const [switching, startTransition] = React.useTransition();

  const onPlatform = plane === "platform";
  const memberships = userMemberships?.data ?? [];
  const isCurrent = (orgId: string) => !onPlatform && orgId === organization?.id;
  // A plain member sees only the cabinets they can switch to.
  const others = memberships.filter((m) => !isCurrent(m.organization.id));

  // setActive rotates the Clerk session to the new org; the refresh then
  // re-runs the server tree under it and the (practice) layout's
  // key={practiceId} remounts the page column (client state would otherwise
  // survive the refresh — docs/audit-org-switch-staleness.md). Record URLs
  // (/patients/<id>) belong to the old cabinet, so land on the section root.
  async function handleSelect(organizationId: string) {
    if (!isLoaded) return;
    await setActive({ organization: organizationId });
    const section = onPlatform ? "/dashboard" : `/${pathname.split("/")[1] ?? "dashboard"}`;
    startTransition(() => {
      if (pathname !== section) router.push(section);
      router.refresh();
    });
  }

  // Newly created cabinets must show up without a full reload.
  function handleOpenChange(open: boolean) {
    if (open) void userMemberships?.revalidate?.();
  }

  return (
    <DropdownMenu.Root onOpenChange={handleOpenChange}>
      <DropdownMenu.Trigger
        className="flex max-w-[16rem] items-center gap-1.5 text-left font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground outline-none transition-colors duration-150 ease-out hover:text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring data-[state=open]:text-primary"
        aria-label={onPlatform ? "Schimbă spațiul de lucru" : "Schimbă cabinetul"}
        aria-busy={switching || undefined}
        data-switching={switching || undefined}
      >
        {/* hasImage, NOT imageUrl: Clerk always returns a URL, serving a
            generated initials avatar when the cabinet never uploaded a logo.
            Gating on the URL therefore shows that placeholder to everyone —
            hasImage is the only flag that distinguishes a real upload. */}
        {!onPlatform && organization?.hasImage && (
          <Image
            src={organization.imageUrl}
            alt=""
            width={18}
            height={18}
            unoptimized
            className="size-[18px] shrink-0 object-contain"
          />
        )}
        <span className={switching ? "truncate opacity-60" : "truncate"}>
          {onPlatform ? "Platformă" : (organization?.name ?? "Cabinet")}
        </span>
        <span aria-hidden className="text-faint">
          ▾
        </span>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50 min-w-[14rem] border border-border bg-card"
        >
          {superAdmin ? (
            <>
              <DropdownMenu.Label className="px-4 pt-2.5 pb-1 font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
                Spațiu de lucru
              </DropdownMenu.Label>
              <DropdownMenu.Item asChild>
                <Link href="/platform/today" className={ITEM} aria-current={onPlatform ? "page" : undefined}>
                  Platformă
                  {onPlatform && <Tick />}
                </Link>
              </DropdownMenu.Item>
              {memberships.map((m) => (
                <OrgItem
                  key={m.organization.id}
                  org={m.organization}
                  current={isCurrent(m.organization.id)}
                  onSelect={() => handleSelect(m.organization.id)}
                />
              ))}
              {DEMO_APP_URL ? (
                <DropdownMenu.Item asChild>
                  <a href={`${DEMO_APP_URL}/dashboard`} className={ITEM}>
                    Demo
                  </a>
                </DropdownMenu.Item>
              ) : (
                <DropdownMenu.Item disabled className={cn(ITEM, "cursor-default text-faint")}>
                  Demo
                  <span className="ml-auto text-[10px] text-faint">în curând</span>
                </DropdownMenu.Item>
              )}
            </>
          ) : (
            others.map((m) => (
              <OrgItem key={m.organization.id} org={m.organization} onSelect={() => handleSelect(m.organization.id)} />
            ))
          )}
          {!onPlatform && (
            <>
              {(superAdmin || others.length > 0) && (
                <DropdownMenu.Separator className="h-px bg-border-muted" />
              )}
              <DropdownMenu.Item asChild>
                <Link
                  href="/organizations/new"
                  className="flex cursor-pointer items-center gap-2 px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-primary outline-none data-highlighted:bg-primary-soft"
                >
                  <span aria-hidden>+</span> Organizație nouă
                </Link>
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function Tick() {
  return (
    <span aria-hidden className="ml-auto text-primary">
      ✓
    </span>
  );
}

function OrgItem({
  org,
  current = false,
  onSelect,
}: {
  org: { name: string; hasImage: boolean; imageUrl: string };
  current?: boolean;
  onSelect: () => void;
}) {
  return (
    <DropdownMenu.Item
      onSelect={current ? undefined : onSelect}
      aria-current={current ? "page" : undefined}
      className={ITEM}
    >
      {org.hasImage && (
        <Image
          src={org.imageUrl}
          alt=""
          width={20}
          height={20}
          unoptimized
          className="size-5 shrink-0 object-contain"
        />
      )}
      <span className="truncate">{org.name}</span>
      {current && <Tick />}
    </DropdownMenu.Item>
  );
}
