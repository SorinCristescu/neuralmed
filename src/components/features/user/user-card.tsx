"use client";

import Image from "next/image";
import Link from "next/link";
import { useUser } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// User block — bottom of the sidebar. Avatar + name, links to /profile.
export function UserCard() {
  const pathname = usePathname();
  const { user } = useUser();
  if (!user) return null;

  const name =
    user.fullName || user.primaryEmailAddress?.emailAddress || "Profilul meu";

  const active = pathname === "/profile";

  return (
    <Link
      href="/profile"
      className={cn(
        "flex items-center gap-3 py-4 px-2 rounded-none bg-transparent! font-mono text-xs font-medium uppercase tracking-[0.04em]",
        "hover:text-primary!",
        "group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-2",
        active ? "text-primary! bg-surface-deep!" : "text-foreground!",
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
        <span
          className={cn(
            "rounded-none bg-transparent! font-mono text-xs font-medium uppercase tracking-[0.04em]",
            "hover:text-primary!",
            active ? "text-primary! bg-surface-deep!" : "text-foreground!",
          )}
        >
          {name}
        </span>
        <span className="block font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
          Profil
        </span>
      </span>
    </Link>
  );
}
