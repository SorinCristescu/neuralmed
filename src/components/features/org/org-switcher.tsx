"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useOrganization, useOrganizationList } from "@clerk/nextjs";
import { DropdownMenu } from "radix-ui";

import { useDemoIdentity } from "@/components/features/demo/DemoIdentity";
import { notify } from "@/lib/toast";

const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "1";

const LABEL =
  "flex max-w-[16rem] items-center gap-1.5 text-left font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground";

// Cabinet switcher — the first crumb of the top-bar breadcrumb. Closed: the
// active cabinet's name + logo. Open: the other cabinets (if any) + "new
// cabinet". Custom NM styling on the Radix primitive; no Clerk prebuilt UI.
// Only administrators get the menu; every other member sees the name + logo
// of the cabinet they belong to.
export function OrgSwitcher({ canSwitch }: { canSwitch: boolean }) {
  const { organization } = useOrganization();
  // Demo deployment: the demo cabinet's own name ("Demo").
  const demoCabinet = useDemoIdentity()?.cabinet;
  const name = (IS_DEMO ? demoCabinet?.name : organization?.name) ?? "Cabinet";
  const { isLoaded, setActive, userMemberships } = useOrganizationList({
    userMemberships: { infinite: true },
  });
  const router = useRouter();
  const pathname = usePathname();
  const [switching, startTransition] = React.useTransition();

  // The demo shows only its own cabinet: the visitor's real cabinets are
  // never listed (switching to one would leave the demo cabinet).
  const others = IS_DEMO
    ? []
    : (userMemberships?.data?.filter(
        (m) => m.organization.id !== organization?.id,
      ) ?? []);

  // setActive rotates the Clerk session to the new org; the refresh then
  // re-runs the server tree under it and the (practice) layout's
  // key={practiceId} remounts the page column (client state would otherwise
  // survive the refresh — docs/audit-org-switch-staleness.md). Record URLs
  // (/patients/<id>) belong to the old cabinet, so land on the section root.
  async function handleSelect(organizationId: string) {
    if (!isLoaded) return;
    await setActive({ organization: organizationId });
    const section = `/${pathname.split("/")[1] ?? "dashboard"}`;
    startTransition(() => {
      if (pathname !== section) router.push(section);
      router.refresh();
    });
  }

  // Newly created cabinets must show up without a full reload.
  function handleOpenChange(open: boolean) {
    if (open) void userMemberships?.revalidate?.();
  }

  // hasImage, NOT imageUrl: Clerk always returns a URL, serving a generated
  // initials avatar when the cabinet never uploaded a logo. Gating on the URL
  // therefore shows that placeholder to everyone — hasImage is the only flag
  // that distinguishes a real upload.
  // The demo never shows the visitor's real cabinet logo.
  const logo = !IS_DEMO && organization?.hasImage && (
    <Image
      src={organization.imageUrl}
      alt=""
      width={18}
      height={18}
      unoptimized
      className="size-[18px] shrink-0 object-contain"
    />
  );

  if (!canSwitch) {
    return (
      <span className={LABEL}>
        {logo}
        <span className="truncate">{name}</span>
      </span>
    );
  }

  return (
    <DropdownMenu.Root onOpenChange={handleOpenChange}>
      <DropdownMenu.Trigger
        className="flex max-w-[16rem] items-center gap-1.5 text-left font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground outline-none transition-colors duration-150 ease-out hover:text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring data-[state=open]:text-primary"
        aria-label="Schimbă cabinetul"
        aria-busy={switching || undefined}
        data-switching={switching || undefined}
      >
        {logo}
        <span className={switching ? "truncate opacity-60" : "truncate"}>
          {name}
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
          {others.map((m) => (
            <DropdownMenu.Item
              key={m.organization.id}
              onSelect={() => handleSelect(m.organization.id)}
              className="flex cursor-pointer items-center gap-2 px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground outline-none data-highlighted:bg-surface-card"
            >
              {m.organization.hasImage && (
                <Image
                  src={m.organization.imageUrl}
                  alt=""
                  width={20}
                  height={20}
                  unoptimized
                  className="size-5 shrink-0 object-contain"
                />
              )}
              <span className="truncate">{m.organization.name}</span>
            </DropdownMenu.Item>
          ))}
          {others.length > 0 && (
            <DropdownMenu.Separator className="h-px bg-border-muted" />
          )}
          <DropdownMenu.Item
            asChild
            onSelect={(e) => {
              // The demo never creates a real Clerk organisation.
              if (!IS_DEMO) return;
              e.preventDefault();
              notify.warning("În cabinetul demo nu se creează organizații noi.");
            }}
          >
            <Link
              href={IS_DEMO ? "#" : "/organizations/new"}
              className="flex cursor-pointer items-center gap-2 px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-primary outline-none data-highlighted:bg-primary-soft"
            >
              <span aria-hidden>+</span> Organizație nouă
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
