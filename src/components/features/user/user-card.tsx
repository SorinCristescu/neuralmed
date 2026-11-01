"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Hint } from "@/components/ui/hint";
import { useUserView } from "@/lib/identity-view";
import { cn } from "@/lib/utils";

// User block — bottom of the sidebar. Avatar + name, links to the profile of
// the shell it sits in (/profile, or /platform/profile on the platform).
export function UserCard({ href = "/profile" }: { href?: string }) {
  const pathname = usePathname();
  const { user } = useUserView();
  if (!user) return null;

  const name =
    user.fullName || user.primaryEmailAddress?.emailAddress || "Profilul meu";

  const active = pathname === href;

  return (
    // Right: the card sits at the foot of the sidebar.
    <Hint
      text="Profilul dumneavoastră: date personale, preferințe și ieșirea din cont"
      side="right"
    >
      <Link
        href={href}
        // On the icon rail the name below is hidden, which would leave the link
        // with no name at all; the avatar's alt is empty on purpose.
        aria-label={name}
        className={cn(
          "flex items-center gap-1 py-2 px-2 rounded-none bg-transparent! font-mono text-xs font-medium uppercase tracking-[0.04em]",
          "hover:text-white! hover:bg-primary!",
          "group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-1",
          active ? "text-white! bg-primary!" : "text-foreground!",
        )}
      >
        <Image
          src={user.imageUrl}
          alt=""
          width={32}
          height={32}
          unoptimized
          className="size-7 shrink-0 object-cover"
        />
        <span className="min-w-0 group-data-[collapsible=icon]:hidden">
          <span className="rounded-none font-mono text-xs font-medium uppercase tracking-[0.04em]">
            {name}
          </span>
        </span>
      </Link>
    </Hint>
  );
}
