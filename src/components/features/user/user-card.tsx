"use client";

import Image from "next/image";
import Link from "next/link";
import { useUser } from "@clerk/nextjs";

// User block — bottom of the sidebar. Avatar + name, links to /profile.
export function UserCard() {
  const { user } = useUser();
  if (!user) return null;

  const name =
    user.fullName ||
    user.primaryEmailAddress?.emailAddress ||
    "Profilul meu";

  return (
    <Link
      href="/profile"
      className="flex items-center gap-3 border-t border-border p-4 transition-colors duration-150 ease-out hover:bg-surface-deep focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
    >
      <Image
        src={user.imageUrl}
        alt=""
        width={32}
        height={32}
        unoptimized
        className="size-8 shrink-0 border border-border object-cover"
      />
      <span className="min-w-0">
        <span className="block truncate font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground">
          {name}
        </span>
        <span className="block font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
          Profil
        </span>
      </span>
    </Link>
  );
}
