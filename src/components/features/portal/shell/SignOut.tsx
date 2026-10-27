"use client";

import { useClerk } from "@clerk/nextjs";
import { LogOut } from "lucide-react";

/** Ieșire din cont: back to the site, the session ended. */
export function SignOut() {
  const { signOut } = useClerk();
  return (
    <button
      type="button"
      onClick={() => void signOut({ redirectUrl: "/" })}
      className="flex min-h-[52px] w-full items-center gap-3 bg-card px-4 py-3 text-left text-sm font-medium text-danger-strong transition-colors duration-150 hover:bg-[var(--p-press)]"
    >
      <LogOut aria-hidden className="size-4" /> Ieșire din cont
    </button>
  );
}
